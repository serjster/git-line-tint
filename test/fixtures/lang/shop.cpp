#include <string>
#include <vector>
#include <algorithm>

namespace shop {

enum class Status {
    Open,
    Paid,
};

struct Item {
    std::string name;
    double price = 0;
    int qty = 0;
};

class Cart {
public:
    Cart() = default;

    void add(Item item) {
        items_.push_back(std::move(item));
    }

    double total() const;

    template <typename F>
    void each(F fn) const {
        for (const auto &item : items_) {
            fn(item);
        }
    }

private:
    std::vector<Item> items_;
};

double Cart::total() const {
    double total = 0;
    each([&](const Item &item) {
        if (item.price > 0) {
            total += item.price * item.qty;
        }
    });
    return total;
}

template <typename T>
class Box {
public:
    explicit Box(T value) : value_(value) {
    }

    T get() const {
        return value_;
    }

private:
    T value_;
};

} // namespace shop

static const char *name(shop::Status s)
{
    switch (s) {
    case shop::Status::Paid:
        return "paid";
    default:
        return "open";
    }
}

int main() {
    shop::Cart cart;
    shop::Box<int> box(1);
    return static_cast<int>(cart.total()) + box.get() + (name(shop::Status::Open) ? 0 : 1);
}
