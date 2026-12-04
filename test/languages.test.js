'use strict';

// The outline the map draws for sample files in Rust, C, C++ and Python
// (test/fixtures/lang). Two cases per language family:
//  - no language extension installed: structure comes from braces or
//    indentation alone;
//  - with one: structure comes from document symbols, whose names the
//    language servers decorate. Those names below were recorded from
//    rust-analyzer 0.3.3138 and ms-vscode.cpptools 1.35.6 in VS Code 1.148.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildStructure } = require('../lib/structure');

function outline(lines, symbols, languageId) {
  const { blocks } = buildStructure(lines, symbols, languageId);
  const level = blocks.map(() => 0);
  blocks.forEach((b, i) => {
    level[i] = b.parent < 0 ? 0 : level[b.parent] + (blocks[b.parent].label ? 1 : 0);
  });
  return blocks.flatMap((b, i) => (b.label ? [`${'  '.repeat(level[i])}${b.kind} ${b.label} ${b.start + 1}-${b.end + 1}`] : []));
}
const fixture = (name) => fs.readFileSync(path.join(__dirname, 'fixtures', 'lang', name), 'utf8').split('\n');
const expected = (text) => text.replace(/^\n/, '').trimEnd().split('\n');

test('Rust without a language extension', () => {
  assert.deepEqual(
    outline(fixture('shop.rs'), [], 'rust'),
    expected(`
struct Item 4-7
enum Status 9-12
interface Priced 14-20
  function discounted 17-19
namespace Item 22-26
  function price 23-25
struct Cart 28-30
namespace Cart 32-46
  function new 33-35
  function total 37-45
namespace report 48-59
  function summary 49-58
function main 61-69`)
  );
});

test('C without a language extension', () => {
  assert.deepEqual(
    outline(fixture('shop.c'), [], 'c'),
    expected(`
struct item 7-11
struct cart 18-21
function item_cost 23-26
function cart_total 28-39
function status_name 41-49
function dump 52-55
function main 58-63`)
  );
});

test('C++ without a language extension', () => {
  assert.deepEqual(
    outline(fixture('shop.cpp'), [], 'cpp'),
    expected(`
namespace shop 5-63
  enum Status 7-10
  struct Item 12-16
  class Cart 18-37
    function add 22-24
    function each 29-33
  function total 39-47
  class Box 50-61
    function Box 52-53
    function get 55-57
function name 65-73
function main 75-79`)
  );
});

test('Python without a language extension', () => {
  assert.deepEqual(
    outline(fixture('shop.py'), [], 'python'),
    expected(`
class Item 6-9
class Cart 12-40
  function __init__ 15-17
  function total 19-26
  function count 29-30
  function checkout 32-40
    function attempt 36-37
function receipt 43-48`)
  );
});

const range = (a, b) => ({ start: { line: a }, end: { line: b } });
const sym = (name, kind, a, b, children = []) => ({ name, kind, range: range(a, b), children });

test('Rust symbols: an impl block is labelled with its type', () => {
  const symbols = [
    sym('impl Priced for Item', 18, 21, 25, [sym('price', 11, 22, 24)]),
    sym('impl Cart', 18, 31, 45, [sym('new', 11, 32, 34), sym('total', 11, 36, 44)]),
  ];
  assert.deepEqual(outline(fixture('shop.rs'), symbols, 'rust').filter((l) => /Item 22|Cart 32|price|new|total/.test(l)), [
    'namespace Item 22-26',
    '  function price 23-25',
    'namespace Cart 32-46',
    '  function new 33-35',
    '  function total 37-45',
  ]);
});

test('C symbols: parameter lists are dropped and a typedef absorbs its unnamed type', () => {
  const symbols = [
    sym('SQUARE(x)', 13, 4, 4),
    sym('status_t', 10, 12, 15),
    sym('__unnamed_enum_0401_1', 9, 12, 15),
    sym('cart_t', 10, 17, 20),
    sym('cart', 22, 17, 20),
    sym('item_cost(const item *)', 11, 22, 25),
    sym('cart_total(const cart_t *)', 11, 27, 38),
  ];
  // Declarations the symbols do not cover (here `struct item`) still come from the braces.
  assert.deepEqual(outline(fixture('shop.c'), symbols, 'c').slice(0, 5), [
    'struct item 7-11',
    'enum status_t 13-16',
    'struct cart_t 18-21',
    'function item_cost 23-26',
    'function cart_total 28-39',
  ]);
});

test('C++ symbols: qualifiers and template arguments are dropped', () => {
  const symbols = [
    sym('shop', 2, 4, 62, [
      sym('Cart', 4, 17, 36, [sym('Cart()', 5, 19, 19), sym('add(Item)', 5, 21, 23), sym('each<F>(F) const', 5, 27, 32)]),
      sym('total() const', 11, 38, 46),
    ]),
  ];
  const lines = outline(fixture('shop.cpp'), symbols, 'cpp');
  assert.deepEqual(lines.filter((l) => /shop|Cart|add|each|total/.test(l)), [
    'namespace shop 5-63',
    '  class Cart 18-37',
    '    function add 22-24',
    '    function each 28-33',
    '  function total 39-47',
  ]);
});
