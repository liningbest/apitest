"""Reserve a per-request estimate before dispatch, including concurrent requests."""

import math
import time
import uuid
from .history import database
from .providers import estimate_tokens


class LimitReached(ValueError):
    pass


def cost(t, inputs, outputs, reasoning=0, cached=0, written=0, upper=False):
    if t.price_in is None or t.price_out is None:
        return None
    p = t.pricing
    pi, po = t.price_in, t.price_out
    if upper:
        pi = max(pi, p.get("cached", pi), p.get("written", pi))
        po = max(po, p.get("reasoning", po))
    total = (
        max(0, inputs - cached - written) * pi
        + cached * p.get("cached", pi)
        + written * p.get("written", pi)
        + max(0, outputs - reasoning) * po
        + reasoning * p.get("reasoning", po)
    )
    return total * p.get("multiplier", 1) / 1e6


def estimate(t, prompt, maximum, system=""):
    return cost(t, estimate_tokens(prompt) + estimate_tokens(system or "") + 32, maximum, upper=True)


def spent(db):
    return db.execute(
        "SELECT coalesce(sum(amount),0) FROM ledger WHERE day=?", (time.strftime("%Y-%m-%d"),)
    ).fetchone()[0]


def capped(requested, configured, fallback=0):
    """A per-job override can tighten, but cannot lift, a configured ceiling."""
    value = float(requested or 0)
    ceiling = float(configured or 0)
    if any(not math.isfinite(v) or v < 0 for v in (value, ceiling)):
        raise ValueError("预算无效")
    if value and ceiling:
        return min(value, ceiling)
    return value or ceiling or fallback


class Budget:
    def __init__(self, count=0, limit=0, daily=0):
        self.maximum = int(count or 0)
        self.limit = float(limit or 0)
        self.daily = float(daily or 0)
        self.count = 0
        self.amount = 0
        self.unpriced = 0
        if any(v < 0 or not math.isfinite(v) for v in [self.maximum, self.limit, self.daily]):
            raise ValueError("预算必须是非负数")

    @classmethod
    def from_settings(cls, o, d, fallback=0):
        count = capped(o.get("max_requests"), d.get("max_requests"), fallback)
        if int(count) != count:
            raise ValueError("请求上限应为整数")
        return cls(count, capped(o.get("budget"), d.get("budget")), d.get("daily_budget"))

    def reserve(self, amount):
        if self.maximum and self.count >= self.maximum:
            raise LimitReached("达到请求上限")
        if amount is None and (self.limit or self.daily):
            raise LimitReached("已设置预算，请先配置完整单价")
        if amount is not None and (not math.isfinite(amount) or amount < 0):
            raise ValueError("价格无效")
        if self.limit and self.amount + amount > self.limit:
            raise LimitReached("达到本次预算上限")
        token = None
        if amount is not None:
            token = uuid.uuid4().hex
            with database() as db:
                db.execute("BEGIN IMMEDIATE")
                if self.daily and spent(db) + amount > self.daily:
                    raise LimitReached("达到每日预算上限")
                db.execute("INSERT INTO ledger VALUES(?,?,?)", (token, time.strftime("%Y-%m-%d"), amount))
            self.amount += amount
        else:
            self.unpriced += 1
        self.count += 1
        return token, amount

    def settle(self, reservation, actual):
        token, reserved = reservation
        if token and actual is not None:
            with database() as db:
                db.execute("UPDATE ledger SET amount=? WHERE id=?", (actual, token))
            self.amount += actual - reserved

    def summary(self):
        return {"requests": self.count, "estimated_usd": self.amount, "unpriced": self.unpriced}
