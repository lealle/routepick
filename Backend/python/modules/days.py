"""/optimize 의 days 값 검사. 외부 패키지 없이 쓸 수 있는 순수 함수입니다."""

DEFAULT_DAYS = 1
# Spring AiGenerationRequest.MAX_DAYS 와 같은 값이어야 합니다.
MAX_DAYS = 10

MISSING = object()


def parse_fixed_days(places, n_days):
    """날짜를 고정한 장소 {목록에서의 위치: 날짜}. fixed_day 가 1~n_days 정수가 아니면 ValueError."""
    fixed = {i: parse_days(place["fixed_day"]) for i, place in enumerate(places) if "fixed_day" in place}
    if any(day > n_days for day in fixed.values()):
        raise ValueError("fixed_day must be within the trip")
    return fixed


def parse_days(value=MISSING):
    """days 가 없으면 기본값 1, 있으면 1~MAX_DAYS 정수만 허용합니다. 아니면 ValueError."""
    if value is MISSING:
        return DEFAULT_DAYS
    # bool 은 int 의 하위 타입이라 따로 막습니다. 문자열·실수·None 도 거절합니다.
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError("days must be an integer")
    if not 1 <= value <= MAX_DAYS:
        raise ValueError(f"days must be between 1 and {MAX_DAYS}")
    return value
