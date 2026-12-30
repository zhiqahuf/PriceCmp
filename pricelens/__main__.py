"""允许通过 `python -m pricelens` 直接运行。"""

from .cli import main

if __name__ == "__main__":
    raise SystemExit(main())
