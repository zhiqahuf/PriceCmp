"""平台适配器：京东 / 淘宝 / 拼多多（实时）与内置演示数据引擎。"""

from .base import AccessBlockedError, AdapterError, BaseAdapter, EmptyResultError, HttpClient, HttpResponse
from .jd import JDAdapter
from .pdd import PDDAdapter
from .taobao import TaobaoAdapter

LIVE_ADAPTERS: dict[str, type[BaseAdapter]] = {
    "jd": JDAdapter,
    "taobao": TaobaoAdapter,
    "pdd": PDDAdapter,
}

__all__ = [
    "AccessBlockedError",
    "AdapterError",
    "BaseAdapter",
    "EmptyResultError",
    "HttpClient",
    "HttpResponse",
    "JDAdapter",
    "PDDAdapter",
    "TaobaoAdapter",
    "LIVE_ADAPTERS",
]
