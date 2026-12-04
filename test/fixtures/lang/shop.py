import asyncio
from dataclasses import dataclass


@dataclass
class Item:
    name: str
    price: float
    qty: int = 1


class Cart:
    """A shopping cart."""

    def __init__(self):
        self.items = []
        self.log = []

    def total(self) -> float:
        total = 0.0
        for item in self.items:
            if item.price > 0:
                total += item.price * item.qty
            else:
                self.log.append(item.name)
        return total

    @property
    def count(self):
        return len(self.items)

    async def checkout(
        self,
        retries: int = 3,
    ) -> bool:
        def attempt(n):
            return n < retries

        await asyncio.sleep(0)
        return attempt(0)


def receipt(cart: Cart) -> str:
    lines = [
        f"{item.name}: {item.price}"
        for item in cart.items
    ]
    return "\n".join(lines)


if __name__ == "__main__":
    cart = Cart()
    print(receipt(cart))
