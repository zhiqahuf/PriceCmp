"""命令行入口：collect / batch / web。"""

from __future__ import annotations

import argparse
import csv
import io
import json
import os
import re
import sys
from datetime import datetime
from pathlib import Path
from typing import Any

from . import __version__
from .exporter import build_csv_text, safe_filename
from .models import (
    MODES,
    PLATFORM_META,
    PLATFORMS,
    ROLE_LABELS,
    SORT_LABELS,
    SORTS,
)
from .pipeline import collect, load_cookies_file
from .utils import (
    display_width,
    format_price,
    format_rating,
    format_sales,
    now_iso,
    pad_display,
    platform_label,
    truncate_display,
)

# ---------------------------------------------------------------------------
# 终端着色与文本排版
# ---------------------------------------------------------------------------

RESET = "\x1b[0m"
BOLD = "\x1b[1m"
DIM = "\x1b[2m"
TEAL = "\x1b[38;5;30m"
GREEN = "\x1b[38;5;35m"
BLUE = "\x1b[38;5;32m"
VIOLET = "\x1b[38;5;98m"
AMBER = "\x1b[38;5;166m"
RED = "\x1b[38;5;160m"
GRAY = "\x1b[38;5;244m"

ROLE_COLORS = {
    "best_value": GREEN,
    "low_price": BLUE,
    "top_rated": VIOLET,
    "best_seller": AMBER,
}
PLATFORM_ANSI = {"jd": RED, "taobao": AMBER, "pdd": "\x1b[38;5;161m", "douyin": "\x1b[38;5;60m"}

STATUS_LABELS = {
    "live_ok": "实时成功",
    "fallback": "已回退演示",
    "blocked": "被拦截",
    "error": "采集异常",
    "demo": "演示数据",
}
EFFECTIVE_LABELS = {
    "demo": "演示数据",
    "live": "实时数据",
    "mixed": "混合数据",
    "empty": "无有效数据",
}


class Palette:
    def __init__(self, enabled: bool):
        self.enabled = enabled

    def paint(self, text: str, *codes: str) -> str:
        if not self.enabled or not codes:
            return text
        return "".join(codes) + text + RESET

    def bold(self, text: str) -> str:
        return self.paint(text, BOLD)

    def dim(self, text: str) -> str:
        return self.paint(text, GRAY)


def _enable_windows_ansi() -> bool:
    if os.name != "nt":
        return True
    try:
        import ctypes

        kernel32 = ctypes.windll.kernel32
        handle = kernel32.GetStdHandle(-11)
        mode = ctypes.c_uint32()
        if not kernel32.GetConsoleMode(handle, ctypes.byref(mode)):
            return False
        kernel32.SetConsoleMode(handle, mode.value | 0x0004)
        return True
    except Exception:
        return False


def _use_color(no_color: bool) -> bool:
    if no_color or os.environ.get("NO_COLOR") or os.environ.get("TERM") == "dumb":
        return False
    if not getattr(sys.stdout, "isatty", lambda: False)():
        return False
    return _enable_windows_ansi()


_WRAP_TOKEN_RE = re.compile(r"[A-Za-z0-9¥￥$][A-Za-z0-9¥￥$.,%+\-_/:]*|.", re.DOTALL)
_CLOSING_PUNCT = set("，。；：、！？）》」』】%,.;:!?)]}")
_OPENING_PUNCT = set("（(《「『【[{")


def _wrap_tokens(text: str) -> list[str]:
    """把文本切成不可拆分的小单元：连续数字/英文/金额保持完整，标点粘附到相邻词。"""
    tokens: list[str] = []
    for raw in _WRAP_TOKEN_RE.findall(str(text)):
        if raw == "\n":
            tokens.append("\n")
        elif raw in _CLOSING_PUNCT and tokens and tokens[-1] not in ("\n", " "):
            tokens[-1] += raw
        elif tokens and tokens[-1] and tokens[-1][-1] in _OPENING_PUNCT and tokens[-1] != "\n":
            tokens[-1] += raw
        else:
            tokens.append(raw)
    return tokens


def wrap_display(text: str, width: int, first_prefix: str = "", next_prefix: str | None = None) -> list[str]:
    """按终端显示宽度换行：中文逐字可断，数字/英文单词/金额不拆开，行首不出现标点。"""
    if next_prefix is None:
        next_prefix = " " * display_width(first_prefix)
    width = max(4, int(width))
    lines: list[str] = []
    current = ""
    current_width = 0
    prefix = first_prefix

    def flush() -> None:
        nonlocal current, current_width, prefix
        lines.append(prefix + current.rstrip())
        current, current_width, prefix = "", 0, next_prefix

    for token in _wrap_tokens(text):
        if token == "\n":
            flush()
            continue
        token_width = display_width(token)
        if current and current_width + token_width > width:
            flush()
            if token == " ":
                continue
        if not current and token == " " and lines:
            continue
        if token_width > width:
            # 超长连贯串（如长 URL/型号）按字符硬切
            for ch in token:
                ch_width = display_width(ch)
                if current and current_width + ch_width > width:
                    flush()
                current += ch
                current_width += ch_width
            continue
        current += token
        current_width += token_width
    if current or not lines:
        lines.append(prefix + current.rstrip())
    return lines


def render_table(
    headers: list[str],
    rows: list[list[str]],
    aligns: list[str],
    max_widths: list[int] | None = None,
) -> list[str]:
    widths: list[int] = []
    for index, header in enumerate(headers):
        widest = display_width(header)
        for row in rows:
            widest = max(widest, display_width(str(row[index]) if index < len(row) else ""))
        if max_widths and index < len(max_widths):
            widest = min(widest, max_widths[index])
        widths.append(max(widest, 1))
    header_cells = [pad_display(headers[i], widths[i], aligns[i] if i < len(aligns) else "left") for i in range(len(headers))]
    lines = ["  ".join(header_cells).rstrip()]
    for row in rows:
        cells = [
            pad_display(str(row[i]) if i < len(row) else "", widths[i], aligns[i] if i < len(aligns) else "left")
            for i in range(len(headers))
        ]
        lines.append("  ".join(cells).rstrip())
    return lines


def sparkline(values: list[float], width: int = 30) -> str:
    blocks = "▁▂▃▄▅▆▇█"
    if not values:
        return "·" * width
    vals = [float(v) for v in values]
    if len(vals) > width:
        step = len(vals) / width
        vals = [vals[min(len(vals) - 1, int(i * step))] for i in range(width)]
    while len(vals) < width:
        vals.insert(0, vals[0])
    low, high = min(vals), max(vals)
    if high - low < 1e-9:
        return blocks[4] * len(vals)
    out = []
    for value in vals:
        ratio = (value - low) / (high - low)
        out.append(blocks[min(len(blocks) - 1, max(0, int(round(ratio * (len(blocks) - 1)))))])
    return "".join(out)


# ---------------------------------------------------------------------------
# 终端报告
# ---------------------------------------------------------------------------


def render_terminal_report(result: dict[str, Any], *, color: bool = False, show_raw: bool = False) -> str:
    pal = Palette(color)
    meta = result["meta"]
    report = result.get("clean_report") or {}
    statuses = result.get("adapter_status") or []
    recs = result.get("recommendations") or []
    products = result.get("products") or []
    trend = result.get("price_trend") or {}
    platforms = result.get("platform_comparison") or []
    insights = result.get("insights") or []
    width = 92
    lines: list[str] = []

    lines.append(
        pal.paint("价镜 PriceLens", BOLD, TEAL)
        + pal.dim("  /  ")
        + pal.bold(f"关键词「{meta['keyword']}」")
    )
    lines.append(pal.dim("─" * width))
    lines.append(
        f"采集时间 {meta['generated_at_label']}  ·  数据来源 {EFFECTIVE_LABELS.get(meta['mode_effective'], meta['mode_effective'])}"
        f"  ·  耗时 {meta['elapsed_ms'] / 1000:.2f}s  ·  排序 {meta['sort_label']}"
    )
    lines.append(
        f"原始 {meta['total_raw']} 条  →  清洗后 {meta['total_clean']} 款"
        f"（剔除无效 {meta['invalid_removed']} · 去重 {meta['duplicates_removed']}）"
    )
    lines.append("")

    # ---- 采集与清洗 ----
    lines.append(pal.bold("◆ 采集与清洗"))
    status_rows = [
        [
            s["label"],
            STATUS_LABELS.get(s["status"], s["status"]),
            str(s["raw_count"]),
            str(s["clean_count"]),
            f"{s['elapsed_ms']}ms",
            s["message"],
        ]
        for s in statuses
    ]
    table_lines = render_table(
        ["平台", "状态", "原始", "有效", "耗时", "说明"],
        status_rows,
        ["left", "left", "right", "right", "right", "left"],
        [8, 12, 6, 6, 8, 44],
    )
    lines.append(table_lines[0])
    lines.append(pal.dim("─" * width))
    lines.extend(table_lines[1:])
    lines.extend(wrap_display(meta.get("data_notice", ""), width, "说明：", "      "))
    changes = report.get("changes") or {}
    if changes:
        lines.append(
            "字段规范化："
            f"平台 {changes.get('platform', 0)} · 价格 {changes.get('price', 0)} · 销量 {changes.get('sales', 0)}"
            f" · 评分 {changes.get('rating', 0)} · 标题 {changes.get('title', 0)} · 链接 {changes.get('url', 0)}"
        )
    lines.append("")

    if not products:
        lines.append(pal.bold("◆ 采集诊断"))
        for s in statuses:
            lines.append(f"· {s['label']}：{s['message']}")
            if s.get("final_url"):
                lines.append(f"  最终地址：{truncate_display(str(s['final_url']), width - 12)}")
            if s.get("suggestion"):
                lines.extend(wrap_display(f"建议：{s['suggestion']}", width, "  ", "  "))
        lines.append("")
        lines.append(pal.dim(f"价镜 PriceLens v{__version__} · 未获得有效商品数据，退出码 2。"))
        return "\n".join(lines)

    # ---- 性价比推荐 ----
    if recs:
        lines.append(pal.bold("◆ 性价比推荐"))
        primary = recs[0]
        lines.append(
            f"{pal.paint('★ ' + primary['label'], BOLD, ROLE_COLORS.get(primary['role'], GREEN))} · {pal.bold(primary['title'])}"
        )
        meta_bits = f"{primary['platform_label']} · {pal.paint(format_price(primary['price']), BOLD)}"
        if primary.get("original_price"):
            discount = f" · 直降 {primary['discount_pct']}%" if primary.get("discount_pct") else ""
            meta_bits += f"（原价 {format_price(primary['original_price'])}{discount}）"
        meta_bits += (
            f" · 销量 {format_sales(primary['sales'])} · 评分 {format_rating(primary['rating'])}"
            f" · 性价比 {primary['value_score']:.1f}"
        )
        lines.append("  " + meta_bits)
        lines.extend(wrap_display("理由：" + primary["reason"], width - 2, "  ", "  "))

        for index, rec in enumerate(recs[1:]):
            is_last = index == len(recs) - 2
            connector = "└─" if is_last else "├─"
            cont = "   " if is_last else "│  "
            bits = (
                f"{rec['platform_label']} {format_price(rec['price'])} · 评分 {format_rating(rec['rating'])}"
                f" · 销量 {format_sales(rec['sales'])} · 性价比 {rec['value_score']:.1f}"
            )
            role_text = pal.paint(rec["label"], BOLD, ROLE_COLORS.get(rec["role"], GREEN))
            lines.append(f"  {pal.dim(connector)} {role_text}  {pal.bold(rec['short_title'])}  {bits}")
            lines.extend(wrap_display("理由：" + rec["reason"], width - 8, f"  {pal.dim(cont)}", f"  {pal.dim(cont)}"))
        lines.append("")

    # ---- 商品横向对比表 ----
    lines.append(pal.bold("◆ 商品横向对比") + pal.dim(f"（{meta['sort_label']}）"))
    product_rows = []
    for product in products:
        rec = product.get("recommendation") or {}
        product_rows.append(
            [
                str(product["rank"]),
                format_price(product["price"]),
                format_sales(product["sales"]),
                format_rating(product["rating"]),
                f"{product['value_score']:.1f}",
                platform_label(product["platform"]),
                rec.get("label", "—"),
                product["title"],
            ]
        )
    table = render_table(
        ["#", "到手价", "销量", "评分", "性价比", "平台", "推荐", "商品"],
        product_rows,
        ["right", "right", "right", "right", "right", "left", "left", "left"],
        [3, 9, 7, 5, 6, 6, 10, 32],
    )
    lines.append(table[0])
    lines.append(pal.dim("─" * width))
    lines.extend(table[1:])
    lines.append(pal.dim("评分缺失显示 —；销量口径见 JSON/CSV，完整链接与标签随导出文件提供。"))
    lines.append("")

    # ---- 30 天价格趋势 ----
    series = trend.get("series") or []
    if series:
        lines.append(pal.bold("◆ 30 天价格趋势") + pal.dim("（▁ 低 → █ 高；30 天，末点为当前价）"))
        series_by_id = {s["id"]: s for s in series}
        product_by_id = {p["id"]: p for p in products}
        chosen: list[dict] = []
        for rec in recs:
            item = series_by_id.get(rec["product_id"])
            if item and item not in chosen:
                chosen.append(item)
        for item in series:
            if len(chosen) >= 4:
                break
            if item not in chosen:
                chosen.append(item)
        for item in chosen[:4]:
            product = product_by_id.get(item["id"], {})
            label = f"{item['short_title']} · {platform_label(item['platform'])}"
            low_tag = "  近30天低价" if product.get("near_low") else ""
            colored_spark = pal.paint(sparkline(item["values"], 30), PLATFORM_ANSI.get(item["platform"], TEAL))
            line = (
                f"{pad_display(label, 24)} {pad_display(format_price(item['current']), 10, 'right')}  "
                f"{colored_spark}{low_tag}"
            )
            lines.append(line)
        lines.extend(wrap_display(trend.get("trend_note", ""), width, "走势说明：", "         "))
        lines.append("")

    # ---- 平台横向对比 ----
    if platforms:
        lines.append(pal.bold("◆ 平台横向对比"))
        platform_rows = [
            [
                row["label"],
                str(row["count"]),
                format_price(row["min_price"]),
                format_price(row["avg_price"]),
                f"{row['avg_rating']:.2f}" if row.get("avg_rating") is not None else "—",
                f"{row['avg_score']:.1f}",
                row["min_product_short"],
            ]
            for row in platforms
        ]
        table = render_table(
            ["平台", "商品数", "最低价", "均价", "平均评分", "平均性价比", "最低价商品"],
            platform_rows,
            ["left", "right", "right", "right", "right", "right", "left"],
            [8, 6, 9, 9, 8, 10, 24],
        )
        lines.append(table[0])
        lines.append(pal.dim("─" * width))
        lines.extend(table[1:])
        lines.append("")

    # ---- 数据洞察 ----
    if insights:
        lines.append(pal.bold("◆ 数据洞察"))
        for insight in insights:
            lines.extend(wrap_display("· " + insight, width, "", "  "))
        lines.append("")

    # ---- 原始样本 ----
    if show_raw and result.get("raw_sample"):
        lines.append(pal.bold("◆ 原始数据样本") + pal.dim("（清洗前，展示前 6 条脏数据）"))
        raw_rows = [
            [
                str(item.get("platform") or "—"),
                str(item.get("price") or "—"),
                str(item.get("sales") or "—"),
                str(item.get("rating") or "—"),
                str(item.get("title") or "（空标题）"),
            ]
            for item in result["raw_sample"][:6]
        ]
        table = render_table(
            ["平台", "原始价格", "原始销量", "原始评分", "商品标题"],
            raw_rows,
            ["left", "left", "left", "left", "left"],
            [6, 12, 12, 10, 36],
        )
        lines.append(table[0])
        lines.append(pal.dim("─" * width))
        lines.extend(table[1:])
        lines.append("")

    lines.append(pal.dim(f"价镜 PriceLens v{__version__} · 仅用于学习研究，请遵守平台规则与 robots 协议；演示数据为合成样本，不代表真实报价。"))
    return "\n".join(lines)


def _progress_printer(stage: str, message: str, percent: int) -> None:
    sys.stderr.write(f"[{percent:3d}%] {message}\n")
    sys.stderr.flush()


def _parse_platforms(raw: str) -> list[str]:
    text = (raw or "").strip().lower()
    if text in ("", "all", "*"):
        return list(PLATFORMS)
    parts = [part for part in re.split(r"[\s,，/]+", text) if part]
    alias = {"京东": "jd", "淘宝": "taobao", "天猫": "taobao", "拼多多": "pdd", "抖音": "douyin", "抖音商城": "douyin"}
    normalized: list[str] = []
    unknown: list[str] = []
    for part in parts:
        key = alias.get(part, part)
        if key in PLATFORMS:
            if key not in normalized:
                normalized.append(key)
        else:
            unknown.append(part)
    if unknown:
        raise ValueError(f"不支持的平台：{'、'.join(unknown)}（可选：jd、taobao、pdd、douyin）")
    if not normalized:
        raise ValueError("至少需要选择一个平台")
    return [p for p in PLATFORMS if p in normalized]


def _write_text(path: str, text: str, *, encoding: str = "utf-8") -> None:
    target = Path(path).expanduser()
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(text, encoding=encoding)


def _load_cookies_arg(path: str | None) -> dict[str, str] | None:
    if not path:
        return None
    return load_cookies_file(path)


# ---------------------------------------------------------------------------
# 子命令
# ---------------------------------------------------------------------------


def cmd_collect(args: argparse.Namespace) -> int:
    try:
        platforms = _parse_platforms(args.platforms)
        cookies = _load_cookies_arg(args.cookies)
    except ValueError as exc:
        print(f"错误：{exc}", file=sys.stderr)
        return 2

    try:
        result = collect(
            args.keyword,
            platforms=platforms,
            mode=args.mode,
            limit=args.limit,
            pages=args.pages,
            timeout=args.timeout,
            sort=args.sort,
            cookies=cookies,
            progress=_progress_printer if args.progress else None,
        )
    except ValueError as exc:
        print(f"错误：{exc}", file=sys.stderr)
        return 2

    fmt = args.format
    output_path = args.output

    if fmt == "json":
        text = json.dumps(result, ensure_ascii=False, indent=2)
        if output_path:
            _write_text(output_path, text + "\n", encoding="utf-8")
            print(f"已写入 JSON：{output_path}", file=sys.stderr)
        else:
            sys.stdout.write(text + "\n")
    elif fmt == "csv":
        text = build_csv_text(result)
        if output_path:
            _write_text(output_path, text, encoding="utf-8-sig")
            print(f"已写入 CSV：{output_path}", file=sys.stderr)
        else:
            sys.stdout.write(text)
    else:
        text = render_terminal_report(result, color=_use_color(args.no_color), show_raw=args.show_raw)
        if output_path:
            plain = render_terminal_report(result, color=False, show_raw=args.show_raw)
            _write_text(output_path, plain + "\n", encoding="utf-8")
            print(f"已写入报告：{output_path}", file=sys.stderr)
        else:
            sys.stdout.write(text + "\n")

    return 0 if result["meta"].get("has_data") else 2


def _read_keywords(args: argparse.Namespace) -> list[str]:
    keywords: list[str] = []
    for item in args.keywords or []:
        text = " ".join(str(item).split())
        if text:
            keywords.append(text)
    if args.file:
        try:
            content = Path(args.file).expanduser().read_text(encoding="utf-8-sig")
        except OSError as exc:
            raise ValueError(f"无法读取关键词文件：{exc}") from exc
        for line in content.splitlines():
            text = " ".join(line.split())
            if text and not text.startswith("#"):
                keywords.append(text)
    deduped: list[str] = []
    seen: set[str] = set()
    for keyword in keywords:
        if keyword not in seen:
            seen.add(keyword)
            deduped.append(keyword)
    return deduped


def cmd_batch(args: argparse.Namespace) -> int:
    try:
        keywords = _read_keywords(args)
        platforms = _parse_platforms(args.platforms)
        cookies = _load_cookies_arg(args.cookies)
    except ValueError as exc:
        print(f"错误：{exc}", file=sys.stderr)
        return 2
    if not keywords:
        print("错误：请至少提供一个关键词（位置参数或 --file 关键词文件）", file=sys.stderr)
        return 2
    if len(keywords) > 50:
        print("错误：单次批量最多 50 个关键词，请拆分后执行", file=sys.stderr)
        return 2

    out_dir = Path(args.out).expanduser() if args.out else Path("reports") / f"batch_{datetime.now():%Y%m%d_%H%M%S}"
    out_dir.mkdir(parents=True, exist_ok=True)
    use_color = _use_color(args.no_color)

    print(f"价镜 PriceLens · 批量采集 {len(keywords)} 个关键词 · 输出目录 {out_dir}")
    items: list[dict] = []
    summary_rows: list[list[str]] = []
    any_data = False

    for index, keyword in enumerate(keywords, start=1):
        print(f"\n▶ [{index}/{len(keywords)}] 正在采集「{keyword}」…")
        try:
            result = collect(
                keyword,
                platforms=platforms,
                mode=args.mode,
                limit=args.limit,
                pages=args.pages,
                timeout=args.timeout,
                sort=args.sort,
                cookies=cookies,
                progress=_progress_printer if args.progress else None,
            )
        except ValueError as exc:
            print(f"  跳过：{exc}", file=sys.stderr)
            continue

        meta = result["meta"]
        stem = f"{index:02d}_{safe_filename(keyword)}"
        json_path = out_dir / f"{stem}.json"
        csv_path = out_dir / f"{stem}.csv"
        json_path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        csv_path.write_text(build_csv_text(result), encoding="utf-8-sig")

        stats = result["stats"]
        recs = result["recommendations"]
        top = recs[0] if recs else None
        if meta["has_data"]:
            any_data = True
            print(
                f"  ✓ 有效 {meta['total_clean']} 款（原始 {meta['total_raw']} · 去重 {meta['duplicates_removed']} · 剔除 {meta['invalid_removed']}）"
                f" · 最低 {format_price(stats['min_price'])} · 均价 {format_price(stats['avg_price'])}"
            )
            if top:
                print(f"    性价比首选：{top['short_title']}（{top['platform_label']} {format_price(top['price'])}，性价比 {top['value_score']:.1f}）")
        else:
            print(f"  ! 未获得有效商品：{meta['data_notice']}")

        items.append(
            {
                "keyword": keyword,
                "ok": meta["has_data"],
                "files": {"json": json_path.name, "csv": csv_path.name},
                "meta": meta,
                "stats": stats,
                "recommendations": recs,
                "insights": result["insights"],
            }
        )
        summary_rows.append(
            [
                str(index),
                keyword,
                str(meta["total_raw"]),
                str(meta["total_clean"]),
                str(meta["duplicates_removed"]),
                str(meta["invalid_removed"]),
                format_price(stats["min_price"]) if stats.get("min_price") is not None else "—",
                format_price(stats["avg_price"]) if stats.get("avg_price") is not None else "—",
                f"{top['short_title']}（{top['platform_label']}）" if top else "—",
                format_price(top["price"]) if top else "—",
            ]
        )

    summary = {
        "generated_at": now_iso(),
        "tool": "价镜 PriceLens",
        "version": __version__,
        "mode": args.mode,
        "platforms": platforms,
        "keyword_count": len(items),
        "out_dir": str(out_dir),
        "items": items,
    }
    (out_dir / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    summary_buffer = io.StringIO(newline="")
    writer = csv.writer(summary_buffer)
    writer.writerow(["序号", "关键词", "原始", "有效", "去重", "剔除", "最低价(元)", "均价(元)", "性价比首选", "首选价(元)", "JSON文件", "CSV文件"])
    for row, item in zip(summary_rows, items):
        writer.writerow(row + [item["files"]["json"], item["files"]["csv"]])
    (out_dir / "summary.csv").write_text(summary_buffer.getvalue(), encoding="utf-8-sig")

    print("")
    print(f"◆ 批量汇总（{len(items)} 个关键词）")
    table = render_table(
        ["#", "关键词", "原始", "有效", "去重", "剔除", "最低价", "均价", "性价比首选", "首选价"],
        summary_rows,
        ["right", "left", "right", "right", "right", "right", "right", "right", "left", "right"],
        [3, 14, 5, 5, 5, 5, 9, 9, 22, 9],
    )
    print(table[0])
    print("─" * 92)
    for line in table[1:]:
        print(line)
    print("")
    print(f"已保存：{out_dir / 'summary.json'} · {out_dir / 'summary.csv'}")
    for item in items:
        print(f"  {item['keyword']} → {out_dir / item['files']['json']} / {out_dir / item['files']['csv']}")

    if args.mode == "live" and not any_data:
        return 2
    return 0


def cmd_web(args: argparse.Namespace) -> int:
    from .web import run_server

    print(f"价镜 PriceLens 演示网页启动中…  http://{args.host}:{args.port}")
    try:
        run_server(host=args.host, port=args.port, open_browser=not args.no_browser)
    except OSError as exc:
        print(f"错误：无法启动 Web 服务：{exc}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("\n已停止演示网页服务。")
    return 0


# ---------------------------------------------------------------------------
# 参数解析
# ---------------------------------------------------------------------------


def _add_collect_options(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--platforms", default="jd,taobao,pdd,douyin", metavar="LIST", help="平台列表，逗号分隔：jd,taobao,pdd,douyin（默认全部）")
    parser.add_argument("--mode", choices=list(MODES), default="auto", help="采集模式：auto 实时优先并自动回退（默认）；live 仅实时；demo 仅演示数据")
    parser.add_argument("--limit", type=int, default=12, help="每个平台最多采集的原始记录数（默认 12）")
    parser.add_argument("--pages", type=int, default=1, help="实时模式每个平台的翻页数（默认 1）")
    parser.add_argument("--timeout", type=float, default=6.0, help="单个实时请求超时秒数（默认 6）")
    parser.add_argument("--sort", choices=list(SORTS), default="price", help="结果排序：price 价格升序（默认）；value/sales/rating 降序")
    parser.add_argument("--cookies", metavar="FILE", help="可选：JSON 文件，映射平台到已登录 Cookie（如 {\"jd\": \"...\"}）")
    parser.add_argument("--progress", action="store_true", help="把采集进度与日志实时输出到 stderr")
    parser.add_argument("--no-color", action="store_true", help="关闭终端 ANSI 颜色")


def build_parser() -> argparse.ArgumentParser:
    epilog = (
        "示例：\n"
        "  python -m pricelens collect \"无线耳机\"\n"
        "  python -m pricelens collect \"机械键盘\" --platforms jd,taobao --mode demo --format json --output out.json\n"
        "  python -m pricelens collect \"无线耳机\" --show-raw --sort price\n"
        "  python -m pricelens batch \"无线耳机\" \"机械键盘\" \"防晒霜\" --out reports/demo\n"
        "  python -m pricelens batch --file keywords.txt --mode auto\n"
        "  python -m pricelens web --port 8765\n"
        "\n"
        "数据来源说明：\n"
        "  auto（默认）会先并发请求京东/淘宝/拼多多/抖音公开搜索页；被登录/风控拦截时自动回退为内置演示数据，\n"
        "  并在报告、JSON 与网页中明确标记，不把演示数据伪装成实时结果。"
    )
    parser = argparse.ArgumentParser(
        prog="pricelens",
        description="价镜 PriceLens —— 电商商品价格自动化采集、清洗、对比与可视化工具。",
        epilog=epilog,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("--version", action="version", version=f"价镜 PriceLens {__version__}")
    sub = parser.add_subparsers(dest="command", required=True)

    p_collect = sub.add_parser(
        "collect",
        help="采集单个关键词并输出终端报告 / JSON / CSV",
        description="采集单个关键词：多平台并发请求 → 清洗去重 → 性价比推荐 → 价格趋势与平台对比。",
    )
    p_collect.add_argument("keyword", metavar="关键词", help="要采集的商品关键词，例如：无线耳机")
    _add_collect_options(p_collect)
    p_collect.add_argument("--format", choices=["table", "json", "csv"], default="table", help="输出格式（默认 table 终端报告）")
    p_collect.add_argument("--output", metavar="PATH", help="写入文件路径（不指定时 table/json/csv 输出到终端）")
    p_collect.add_argument("--show-raw", action="store_true", help="在终端报告中附加清洗前的原始数据样本")
    p_collect.set_defaults(func=cmd_collect)

    p_batch = sub.add_parser(
        "batch",
        help="批量采集多个关键词并自动保存 JSON / CSV / 汇总表",
        description="批量采集多个关键词（位置参数或关键词文件），每个关键词输出完整 JSON 与 CSV，并生成汇总表。",
    )
    p_batch.add_argument("keywords", nargs="*", metavar="关键词", help="一个或多个关键词")
    p_batch.add_argument("--file", metavar="PATH", help="关键词文件：每行一个关键词，# 开头为注释")
    _add_collect_options(p_batch)
    p_batch.add_argument("--out", metavar="DIR", help="批量输出目录（默认 reports/batch_时间戳）")
    p_batch.set_defaults(func=cmd_batch)

    p_web = sub.add_parser("web", help="启动演示网页（初始化示例 + 现场运行采集脚本）", description="启动本地演示网页服务。")
    p_web.add_argument("--host", default="127.0.0.1", help="监听地址（默认 127.0.0.1，仅本机访问）")
    p_web.add_argument("--port", type=int, default=8765, help="监听端口（默认 8765，被占用时自动递增）")
    p_web.add_argument("--no-browser", action="store_true", help="启动后不自动打开浏览器")
    p_web.set_defaults(func=cmd_web)
    return parser


def _configure_stdio() -> None:
    for stream in (sys.stdout, sys.stderr):
        try:
            if hasattr(stream, "reconfigure"):
                stream.reconfigure(encoding="utf-8", errors="replace")
        except (ValueError, OSError):
            pass


def main(argv: list[str] | None = None) -> int:
    _configure_stdio()
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        return int(args.func(args) or 0)
    except KeyboardInterrupt:
        print("\n已取消。", file=sys.stderr)
        return 130
    except BrokenPipeError:
        return 0
    except ValueError as exc:
        print(f"错误：{exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
