"""DB-backed order lifecycle simulator."""

import asyncio
import logging
from datetime import UTC, datetime, timedelta

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.db import AsyncSessionLocal, transactional
from app.models.enums import OrderStatus
from app.models.order import Order, OrderEvent

logger = logging.getLogger("twiggy_genie.simulator")

_NEXT_STATE: dict[OrderStatus, OrderStatus] = {
    OrderStatus.PLACED: OrderStatus.ACCEPTED,
    OrderStatus.ACCEPTED: OrderStatus.PREPARING,
    OrderStatus.PREPARING: OrderStatus.OUT_FOR_DELIVERY,
    OrderStatus.OUT_FOR_DELIVERY: OrderStatus.DELIVERED,
}

_ACTIVE_STATES = [s.value for s in _NEXT_STATE]


async def advance_due_orders(
    session: AsyncSession,
    *,
    now: datetime | None = None,
    step_delay_seconds: int | None = None,
) -> int:
    """Advance all due orders one step forward atomically; returns transition count."""
    current_time = now or datetime.now(UTC)
    delay = (
        step_delay_seconds
        if step_delay_seconds is not None
        else settings.order_step_delay_seconds
    )

    transitions = 0
    async with transactional(session):
        due_orders = list(
            (
                await session.scalars(
                    select(Order).where(
                        Order.status.in_(_ACTIVE_STATES),
                        Order.next_transition_at.is_not(None),
                        Order.next_transition_at <= current_time,
                    )
                )
            ).all()
        )
        for order in due_orders:
            prev_status = OrderStatus(order.status)
            next_status = _NEXT_STATE.get(prev_status)
            if next_status is None:
                continue

            next_at = (
                None
                if next_status == OrderStatus.DELIVERED
                else current_time + timedelta(seconds=delay)
            )
            updated_id = await session.scalar(
                update(Order)
                .where(Order.id == order.id, Order.status == prev_status.value)
                .values(
                    status=next_status.value,
                    next_transition_at=next_at,
                    updated_at=current_time,
                )
                .returning(Order.id)
            )
            if updated_id is None:
                continue

            session.add(
                OrderEvent(
                    order_id=order.id,
                    previous_state=prev_status.value,
                    new_state=next_status.value,
                    reason="Automated simulator progression.",
                    created_at=current_time,
                )
            )
            transitions += 1
    return transitions


class OrderSimulatorRunner:
    """Background task controller managed by FastAPI lifespan."""

    def __init__(self) -> None:
        self._task: asyncio.Task | None = None
        self._stop_event = asyncio.Event()

    @property
    def is_running(self) -> bool:
        return self._task is not None and not self._task.done()

    async def start(self) -> None:
        if not settings.order_simulator_enabled or self.is_running:
            return
        self._stop_event.clear()
        self._task = asyncio.create_task(self._loop(), name="order-simulator")

    async def stop(self) -> None:
        if self._task is None:
            return
        self._stop_event.set()
        self._task.cancel()
        try:
            await self._task
        except asyncio.CancelledError:
            pass
        self._task = None

    async def _loop(self) -> None:
        while not self._stop_event.is_set():
            try:
                async with AsyncSessionLocal() as session:
                    await advance_due_orders(session)
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception("simulator_tick_failed")
            try:
                await asyncio.wait_for(self._stop_event.wait(), timeout=2.0)
            except TimeoutError:
                continue


simulator_runner = OrderSimulatorRunner()
