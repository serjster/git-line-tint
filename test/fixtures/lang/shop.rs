use std::collections::HashMap;

#[derive(Debug)]
pub struct Item {
    name: String,
    price: f64,
}

pub enum Status {
    Open,
    Paid,
}

pub trait Priced {
    fn price(&self) -> f64;

    fn discounted(&self, pct: f64) -> f64 {
        self.price() * (1.0 - pct)
    }
}

impl Priced for Item {
    fn price(&self) -> f64 {
        self.price
    }
}

pub struct Cart {
    items: Vec<Item>,
}

impl Cart {
    pub fn new() -> Self {
        Cart { items: Vec::new() }
    }

    pub fn total(&self) -> f64 {
        let mut total = 0.0;
        for item in &self.items {
            if item.price > 0.0 {
                total += item.price;
            }
        }
        total
    }
}

mod report {
    pub fn summary(status: &super::Status) -> &'static str {
        match status {
            super::Status::Open => {
                "open"
            }
            super::Status::Paid => {
                "paid"
            }
        }
    }
}

fn main() {
    let cart = Cart::new();
    let names: HashMap<String, f64> = HashMap::new();
    let describe = |total: f64| {
        println!("{}", total);
    };
    describe(cart.total());
    println!("{} {}", names.len(), report::summary(&Status::Open));
}
