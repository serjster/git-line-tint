#include <stdio.h>
#include <stdlib.h>

#define MAX_ITEMS 16
#define SQUARE(x) ((x) * (x))

struct item {
    const char *name;
    double price;
    int qty;
};

typedef enum {
    STATUS_OPEN,
    STATUS_PAID
} status_t;

typedef struct cart {
    struct item items[MAX_ITEMS];
    int count;
} cart_t;

static double item_cost(const struct item *it)
{
    return it->price * it->qty;
}

double cart_total(const cart_t *cart)
{
    double total = 0;
    for (int i = 0; i < cart->count; i++) {
        if (cart->items[i].price > 0) {
            total += item_cost(&cart->items[i]);
        } else {
            fprintf(stderr, "skipped\n");
        }
    }
    return total;
}

const char *status_name(status_t s) {
    switch (s) {
    case STATUS_PAID: {
        return "paid";
    }
    default:
        return "open";
    }
}

#ifdef DEBUG
static void dump(const cart_t *cart)
{
    printf("%d\n", cart->count);
}
#endif

int main(int argc, char **argv)
{
    cart_t cart = {0};
    printf("%f %s\n", cart_total(&cart), status_name(STATUS_OPEN));
    return EXIT_SUCCESS;
}
