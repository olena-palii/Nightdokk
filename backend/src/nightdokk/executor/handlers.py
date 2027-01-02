from collections.abc import Callable
from typing import Any

from nightdokk.executor.channel import KNOWN, Call, Handler
from nightdokk.executor.fields import Message


def sending[P: Message, R: Message](
    name: str, params: type[P], result: type[R], answer: Callable[[P, Call], R]
) -> Handler[Any, Any]:
    method = KNOWN[name]
    if (method.params, method.result) != (params, result):
        raise TypeError(f"{name} takes {method.params} and answers {method.result}")
    return Handler(method, answer)


def answering[P: Message, R: Message](
    name: str, params: type[P], result: type[R], answer: Callable[[P], R]
) -> Handler[Any, Any]:
    return sending(name, params, result, lambda given, _call: answer(given))
