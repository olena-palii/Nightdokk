from typing import Annotated

from pydantic import Field

type TokenCount = Annotated[int, Field(ge=0)]
