import asyncio
from collections import defaultdict
from fastapi import WebSocket


class ConnectionManager:
    def __init__(self) -> None:
        self.channels: dict[tuple[str, int], set[WebSocket]] = defaultdict(set)
        self.daemons: set[int] = set()

    async def connect(self, channel: str, user_id: int, ws: WebSocket) -> None:
        await ws.accept()
        self.channels[(channel, user_id)].add(ws)

    def disconnect(self, channel: str, user_id: int, ws: WebSocket) -> None:
        self.channels[(channel, user_id)].discard(ws)

    async def send(self, channel: str, user_id: int, message: dict) -> None:
        for ws in list(self.channels.get((channel, user_id), ())):
            try:
                await asyncio.wait_for(ws.send_json(message), 2)
            except Exception:
                self.disconnect(channel, user_id, ws)


manager = ConnectionManager()
