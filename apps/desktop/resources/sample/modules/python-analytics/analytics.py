"""Polymuse demo: Python analytics module.

Plain business logic. No web framework, no endpoints, no MCP code.
Graftcode Gateway (`gg`) discovers the public static methods below and exposes them
as Grafts and as MCP tools. Every parameter and return value is type-annotated
because Gateway needs the hints to build schemas.

Wire convention (Graftcode Gateway 1.5 over MCP carries scalars only): a collection
argument arrives as JSON text, and a collection result is returned as JSON text
(`-> str`). Polymuse encodes and decodes both sides, so on the canvas these are
ordinary arrays.
"""

import json
import math


def _numbers(value: str | list[float]) -> list[float]:
    """Accept a JSON array (how Gateway delivers lists) or a real list."""
    items = json.loads(value) if isinstance(value, str) else value
    if not isinstance(items, list):
        raise ValueError("numbers must be a JSON array of numbers")
    return [float(n) for n in items]


def _require(numbers: str | list[float]) -> list[float]:
    xs = _numbers(numbers)
    if not xs:
        raise ValueError("numbers must not be empty")
    return xs


def _out(values: list[float]) -> str:
    return json.dumps(values)


class Analytics:
    @staticmethod
    def calculate_average(numbers: str) -> float:
        """Arithmetic mean of the values."""
        xs = _require(numbers)
        return sum(xs) / len(xs)

    @staticmethod
    def calculate_sum(numbers: str) -> float:
        """Sum of the values."""
        return float(sum(_numbers(numbers)))

    @staticmethod
    def calculate_minimum(numbers: str) -> float:
        """Smallest value."""
        return min(_require(numbers))

    @staticmethod
    def calculate_maximum(numbers: str) -> float:
        """Largest value."""
        return max(_require(numbers))

    @staticmethod
    def calculate_stddev(numbers: str) -> float:
        """Population standard deviation."""
        xs = _require(numbers)
        mean = sum(xs) / len(xs)
        variance = sum((x - mean) ** 2 for x in xs) / len(xs)
        return math.sqrt(variance)

    @staticmethod
    def detect_outliers(numbers: str, threshold: float) -> str:
        """Values whose z-score magnitude exceeds `threshold` (e.g. 2.0). Returns a JSON array."""
        xs = _numbers(numbers)
        if threshold <= 0:
            raise ValueError("threshold must be positive")
        if not xs:
            return _out([])
        mean = sum(xs) / len(xs)
        std = math.sqrt(sum((x - mean) ** 2 for x in xs) / len(xs))
        if std == 0:
            return _out([])
        return _out([x for x in xs if abs(x - mean) / std > threshold])

    @staticmethod
    def normalize_values(numbers: str) -> str:
        """Min-max scale into [0, 1]. Returns a JSON array."""
        xs = _require(numbers)
        lo, hi = min(xs), max(xs)
        if hi == lo:
            return _out([0.0 for _ in xs])
        return _out([(x - lo) / (hi - lo) for x in xs])

    @staticmethod
    def moving_average(numbers: str, window: int) -> str:
        """Trailing moving average with the given window size. Returns a JSON array."""
        xs = _require(numbers)
        if window <= 0:
            raise ValueError("window must be positive")
        if window > len(xs):
            raise ValueError("window must not exceed the number of values")
        return _out([sum(xs[i - window + 1 : i + 1]) / window for i in range(window - 1, len(xs))])
