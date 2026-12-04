'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildStructure, braceBlocks, guessKind, guessName } = require('../lib/structure');

const src = (s) => s.replace(/^\n/, '').split('\n');
const shape = (blocks) => blocks.map((b) => [b.start, b.end, b.kind, b.depth, b.parent]);

test('guessKind reads the opening line', () => {
  assert.equal(guessKind('class Foo {'), 'class');
  assert.equal(guessKind('struct P {'), 'struct');
  assert.equal(guessKind('function f() {'), 'function');
  assert.equal(guessKind('  bar(x) {'), 'function');
  assert.equal(guessKind('const f = (x) => {'), 'function');
  assert.equal(guessKind('  if (x) {'), 'block');
  assert.equal(guessKind('} else {'), 'block');
  assert.equal(guessKind('const o = {'), 'block');
});

test('brace blocks nest, with depth and parent', () => {
  const lines = src(`
class Foo {
  bar() {
    if (x) {
      y();
    }
  }
  baz() {
    z();
  }
}`);
  const { blocks, lineBlock } = buildStructure(lines);
  assert.deepEqual(shape(blocks), [
    [0, 9, 'class', 0, -1],
    [1, 5, 'function', 1, 0],
    [2, 4, 'block', 2, 1],
    [6, 8, 'function', 1, 0],
  ]);
  assert.deepEqual(lineBlock, [0, 1, 2, 2, 2, 1, 3, 3, 3, 0]);
});

test('braces in strings and comments are ignored; one-line blocks are skipped', () => {
  const lines = src(`
function f() {
  const s = "{"; // {
  /* { */ g({ a: 1 });
  /*
   {
  */
}`);
  assert.deepEqual(shape(buildStructure(lines).blocks), [[0, 6, 'function', 0, -1]]);
});

test('`} else {` gives two siblings, not a nest', () => {
  const lines = src(`
if (a) {
  x();
} else {
  y();
}`);
  assert.deepEqual(shape(buildStructure(lines).blocks), [
    [0, 2, 'block', 0, -1],
    [2, 4, 'block', 0, -1],
  ]);
});

test('a brace alone on its line takes its kind from the line above', () => {
  assert.equal(braceBlocks(src('struct P\n{\n  int x;\n}'))[0].kind, 'struct');
});

test('symbols name blocks and absorb their own body braces', () => {
  const lines = src(`
@decorator
class Foo {
  bar() {
    for (;;) {
      y();
    }
  }
}`);
  const range = (a, b) => ({ start: { line: a }, end: { line: b } });
  const symbols = [
    {
      name: 'Foo',
      kind: 4,
      range: range(0, 7), // starts at the decorator, before the brace
      children: [
        { name: 'bar', kind: 5, range: range(2, 6), children: [] },
        { name: 'x', kind: 7, range: range(4, 4), children: [] }, // single line: not a block
      ],
    },
  ];
  const { blocks } = buildStructure(lines, symbols);
  assert.deepEqual(shape(blocks), [
    [0, 7, 'class', 0, -1],
    [2, 6, 'function', 1, 0],
    [3, 5, 'block', 2, 1],
  ]);
  assert.deepEqual(blocks.map((b) => b.name), ['Foo', 'bar', 'for']);
});

test('indentation languages work from symbols alone', () => {
  const lines = src('class A:\n    def f(self):\n        pass\n');
  const range = (a, b) => ({ start: { line: a }, end: { line: b } });
  const symbols = [{ name: 'A', kind: 4, range: range(0, 2), children: [{ name: 'f', kind: 5, range: range(1, 2) }] }];
  assert.deepEqual(shape(buildStructure(lines, symbols).blocks), [
    [0, 2, 'class', 0, -1],
    [1, 2, 'function', 1, 0],
  ]);
});

test('guessName gives one word for a brace block, or nothing', () => {
  assert.equal(guessName('export class Foo extends Bar {'), 'Foo');
  assert.equal(guessName('  if (x) {'), 'if');
  assert.equal(guessName('} else {'), 'else');
  assert.equal(guessName('    case Status.Paid: {'), 'case');
  assert.equal(guessName('    default: {'), 'default');
  assert.equal(guessName('  bar(x) {'), 'bar');
  assert.equal(guessName('const lines = order.items.map((item) => {'), 'callback');
  assert.equal(guessName('const f = function () {'), 'callback');
  assert.equal(guessName('const options = {'), '');
  assert.equal(guessName('{'), '');
});

test('labels: declarations only, so no control flow, callbacks or nested values', () => {
  const lines = src(`
export function receipt(order) {
  const lines = order.items.map((item) => {
    return item.name;
  });
  switch (order.status) {
    case Status.Paid: {
      lines.push('paid');
    }
  }
}
export const defaults = {
  currency: 'EUR',
};`);
  const range = (a, b) => ({ start: { line: a }, end: { line: b } });
  const symbols = [
    {
      name: 'receipt',
      kind: 11,
      range: range(0, 9),
      children: [
        {
          name: 'lines',
          kind: 12,
          range: range(1, 3),
          children: [{ name: 'order.items.map() callback', kind: 11, range: range(1, 3) }],
        },
      ],
    },
    { name: 'defaults', kind: 12, range: range(10, 12) },
  ];
  const { blocks } = buildStructure(lines, symbols);
  assert.deepEqual(
    blocks.map((b) => [b.depth, b.label]),
    [
      [0, 'receipt'],
      [1, ''], // the variable `lines` and its callback: same lines, so one block
      [1, ''], // switch
      [2, ''], // case
      [0, 'defaults'],
    ]
  );
});

test('labels without symbols: declared names and methods, from braces alone', () => {
  const lines = src(`
struct Point {
  int x;
};
class Shape {
  double area() const {
    if (empty) {
      return 0;
    }
    return w * h;
  }
};
fn parse(input: &str) -> Ast {
  loop {
    step();
  }
}`);
  const { blocks } = buildStructure(lines);
  assert.deepEqual(
    blocks.map((b) => [b.depth, b.kind, b.label]),
    [
      [0, 'struct', 'Point'],
      [0, 'class', 'Shape'],
      [1, 'function', 'area'],
      [2, 'block', ''],
      [0, 'function', 'parse'],
      [1, 'block', ''],
    ]
  );
});

test('Python without symbols: classes, functions and control flow from indentation', () => {
  const lines = src(`
import os

class Cart:
    def __init__(self):
        self.items = []

    async def total(self) -> float:
        total = 0
        for item in self.items:
            if item.price > 0:
                total += item.price
        return total


def main():
    cart = Cart()
    print(cart)
`);
  const { blocks } = buildStructure(lines);
  assert.deepEqual(
    blocks.map((b) => [b.start, b.end, b.depth, b.kind, b.label]),
    [
      [2, 11, 0, 'class', 'Cart'],
      [3, 4, 1, 'function', '__init__'],
      [6, 11, 1, 'function', 'total'],
      [8, 10, 2, 'block', ''],
      [9, 10, 3, 'block', ''],
      [14, 16, 0, 'function', 'main'],
    ]
  );
});
