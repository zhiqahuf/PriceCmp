"""结果导出：CSV 文本与安全文件名。"""

from __future__ import annotations

import csv
import io
import re

from .models import ORIGIN_LABELS

CSV_COLUMNS = [
    "排名",
    "平台",
    "商品名称",
    "店铺",
    "到手价(元)",
    "原价(元)",
    "折扣(%)",
    "销量",
    "销量口径",
    "店铺评分",
    "性价比分",
    "推荐标签",
    "商品标签",
    "近30天最低价(元)",
    "30天最高价(元)",
    "数据来源",
    "商品链接",
]


def build_csv_text(result: dict) -> str:
    """把分析结果中的商品列表转换为 UTF-8 CSV 文本（不含 BOM，便于 stdout 输出）。"""
    buffer = io.StringIO(newline="")
    writer = csv.writer(buffer)
    writer.writerow(CSV_COLUMNS)
    for product in result.get("products", []):
        rec = product.get("recommendation") or {}
        writer.writerow(
            [
                product.get("rank", ""),
                _platform_label(product.get("platform", "")),
                product.get("title", ""),
                product.get("shop", ""),
                f"{float(product.get('price', 0)):.2f}",
                f"{float(product['original_price']):.2f}" if product.get("original_price") else "",
                product.get("discount_pct", 0),
                product.get("sales", 0),
                product.get("sales_basis", "销量"),
                f"{float(product['rating']):.1f}" if product.get("rating") is not None else "",
                f"{float(product.get('value_score', 0)):.1f}",
                rec.get("label", ""),
                " / ".join(tag.get("label", "") for tag in product.get("tags", [])),
                f"{float(product.get('low_30d', 0)):.2f}" if product.get("low_30d") is not None else "",
                f"{float(product.get('high_30d', 0)):.2f}" if product.get("high_30d") is not None else "",
                ORIGIN_LABELS.get(product.get("origin", ""), product.get("origin", "")),
                product.get("url", ""),
            ]
        )
    return buffer.getvalue()


def _platform_label(platform: str) -> str:
    from .utils import platform_label

    return platform_label(platform)


def safe_filename(text: str, fallback: str = "result") -> str:
    cleaned = re.sub(r'[\\/:*?"<>|\s]+', "_", str(text or "").strip())
    cleaned = cleaned.strip("._")[:40]
    return cleaned or fallback
