'use strict';

// Block structure of a file for the semantic map: named blocks from the
// language's document symbols, plus brace-matched blocks (if / for / lambdas)
// the symbols do not describe. Pure: no vscode import.

/** vscode.SymbolKind number -> category drawn in the map. */
const SYMBOL_KIND = {
  1: 'namespace', // Module
  2: 'namespace',
  3: 'namespace', // Package
  4: 'class',
  5: 'function', // Method
  8: 'function', // Constructor
  9: 'enum',
  10: 'interface',
  11: 'function',
  22: 'struct',
  24: 'function', // Operator
  // Multi-line values: usually a lambda or an object literal.
  6: 'value',
  7: 'value',
  12: 'value',
  13: 'value',
  18: 'value',
};

const CONTROL =
  /^\s*(?:\}\s*)?(?:if|else|for|foreach|while|switch|case|default|try|catch|finally|do|match|loop|unsafe|synchronized|using|lock|select)\b/;
// A line that opens a type or module, as opposed to a function that merely returns one.
const TYPE_LINE =
  /^\s*(?:(?:export|default|pub(?:\([^)]*\))?|public|private|protected|internal|static|final|abstract|sealed|partial|unsafe|declare|typedef)\s+)*(?:class|interface|trait|protocol|impl|enum|namespace|module|mod|union|record|object)\b/;
const TYPE_KIND = {
  class: 'class', record: 'class', object: 'class',
  interface: 'interface', trait: 'interface', protocol: 'interface',
  enum: 'enum', union: 'struct', struct: 'struct',
  namespace: 'namespace', module: 'namespace', mod: 'namespace', impl: 'namespace',
};
const NAMED_TYPE =
  /\b(class|struct|interface|trait|protocol|enum|union|record|object|namespace|module|mod)\s+([\w$]+)/;
const NAMED_FUNCTION = /\b(?:function\s*\*?|fn|func|def|fun)\s+([\w$]+)/;
// An anonymous function: an arrow, `function (`, a C++ lambda `[..](`, or a Rust closure `|..| {`.
const ANONYMOUS = /=>\s*\{$|\bfunction\s*\*?\s*\(|\[[^\]]*\]\s*\([^{]*\{$|\|[^|]*\|\s*(?:->[^{]*)?\{$/;
// `name(...) {`, with the qualifiers C++, Java and friends allow before the brace.
const SIGNATURE = /\)\s*(?:const|noexcept|override|final|mutable|throws\s+[\w.,\s]+|->\s*[^{;]+)?\s*\{$/;

/**
 * Category and one-word name of a brace block, read from the text that leads
 * up to its `{`. The name is '' when that text gives the block no real name:
 * an assignment target or a called function is not the block's name.
 * @returns {{kind: string, name: string}}
 */
function describeBlock(text) {
  text = text.trim();
  const control = CONTROL.exec(text);
  if (control) return { kind: 'block', name: control[0].replace(/[\s}]/g, '') };
  if (TYPE_LINE.test(text) || !/\(/.test(text)) {
    // Rust: `impl Trait for Type` is about Type; `impl<T> Type<T>` likewise.
    const impl = /\bimpl\b(?:<[^>]*>)?\s+(?:.*\bfor\s+)?([\w$]+)/.exec(text);
    if (impl) return { kind: 'namespace', name: impl[1] };
    // C++: `enum class Name`, `enum struct Name`.
    const scoped = /\benum\s+(?:class|struct)\s+([\w$]+)/.exec(text);
    if (scoped) return { kind: 'enum', name: scoped[1] };
    const type = NAMED_TYPE.exec(text);
    if (type) return { kind: TYPE_KIND[type[1]], name: type[2] };
    const bare = /\b(class|struct|interface|trait|enum|union|namespace)\b/.exec(text);
    if (bare) return { kind: TYPE_KIND[bare[1]], name: '' };
  }
  if (ANONYMOUS.test(text)) return { kind: 'function', name: 'callback' };
  const named = NAMED_FUNCTION.exec(text);
  if (named) return { kind: 'function', name: named[1] };
  if (SIGNATURE.test(text)) {
    // The name is the identifier in front of the parameter list: `double Cart::total() const {`.
    const m = /([\w$~]+)\s*(?:<[^<>()]*>)?\s*\(/.exec(text);
    return { kind: 'function', name: m ? m[1] : '' };
  }
  return { kind: 'block', name: '' };
}

const guessKind = (text) => describeBlock(text).kind;
const guessName = (text) => describeBlock(text).name;

/**
 * Multi-line `{ ... }` blocks. Braces inside quotes and comments are ignored on
 * a best-effort basis (no multi-line strings); unbalanced braces are dropped.
 * @param {string[]} lines
 * @param {string} [languageId] VS Code language id; Rust needs its own quote rule
 */
function braceBlocks(lines, languageId) {
  const rust = languageId === 'rust';
  const blocks = [];
  const stack = [];
  let inComment = false;
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i];
    let quote = '';
    for (let c = 0; c < text.length; c++) {
      const ch = text[c];
      if (inComment) {
        if (ch === '*' && text[c + 1] === '/') {
          inComment = false;
          c++;
        }
      } else if (quote) {
        if (ch === '\\') c++;
        else if (ch === quote) quote = '';
      } else if (rust && ch === "'") {
        // A Rust quote is a char literal ('a', '\\n') or a lifetime ('static), never a string.
        const literal = /^'(?:\\.[^']*|[^\\'])'/.exec(text.slice(c));
        if (literal) c += literal[0].length - 1;
      } else if (ch === '"' || ch === "'" || ch === '`') quote = ch;
      else if (ch === '/' && text[c + 1] === '/') break;
      else if (ch === '/' && text[c + 1] === '*') {
        inComment = true;
        c++;
      } else if (ch === '{') {
        // A brace alone on its line belongs to the line above it (C style),
        // and the block then starts at that line, where its name is.
        const before = text.slice(0, c).trim();
        const above = !before && i > 0 && lines[i - 1].trim() && !/[;{}]\s*$/.test(lines[i - 1]);
        const opener = above ? lines[i - 1].trimEnd() + ' {' : text.slice(0, c + 1);
        stack.push({ start: above ? i - 1 : i, ...describeBlock(opener) });
      } else if (ch === '}' && stack.length) {
        const open = stack.pop();
        if (i > open.start) blocks.push({ start: open.start, end: i, kind: open.kind, name: open.name });
      }
    }
  }
  return blocks;
}

const INDENT_LANGUAGES = new Set(['python', 'cython', 'gdscript']);
const INDENT_DECL = /^(\s*)(?:async\s+)?(class|def|func)\s+([\w$]+)/;
const INDENT_FLOW = /^(\s*)(if|elif|else|for|while|with|try|except|finally|match|case)\b.*:\s*(?:#.*)?$/;
const ENDS_WITH_COLON = /:\s*(?:#.*)?$/;

/**
 * Blocks of an indentation language (Python) when there are no symbols to go
 * by: a `class`, `def` or control line owns the more indented lines that
 * follow it. A signature may run over several lines, up to the one that ends
 * in a colon.
 * @param {string[]} lines
 */
function indentBlocks(lines) {
  const blocks = [];
  const indentOf = (text) => text.length - text.trimStart().length;
  for (let i = 0; i < lines.length; i++) {
    const decl = INDENT_DECL.exec(lines[i]);
    const flow = decl ? null : INDENT_FLOW.exec(lines[i]);
    if (!decl && !flow) continue;
    const indent = (decl || flow)[1].length;
    let head = i; // last line of the signature
    while (head < lines.length - 1 && head - i < 40 && !ENDS_WITH_COLON.test(lines[head])) head++;
    if (!ENDS_WITH_COLON.test(lines[head])) continue;
    let end = head;
    for (let j = head + 1; j < lines.length; j++) {
      if (!lines[j].trim()) continue;
      if (indentOf(lines[j]) <= indent) break;
      end = j;
    }
    if (end === head) continue;
    const kind = !decl ? 'block' : decl[2] === 'class' ? 'class' : 'function';
    blocks.push({ start: i, end, kind, name: decl ? decl[3] : flow[2] });
  }
  return blocks;
}

/** Flattens a DocumentSymbol tree (or flat SymbolInformation list) into multi-line blocks. */
function symbolBlocks(symbols, out = []) {
  for (const s of symbols || []) {
    const range = s.range || (s.location && s.location.range);
    // rust-analyzer reports an `impl` block as an object; it is a namespace of methods.
    const kind = /^impl\b/.test(s.name || '') ? 'namespace' : SYMBOL_KIND[s.kind];
    if (range && kind && range.end.line > range.start.line) {
      out.push({ start: range.start.line, end: range.end.line, kind, name: s.name || '', symbol: true });
    }
    symbolBlocks(s.children, out);
  }
  return out;
}

const IMPL = /^impl\b(?:<[^>]*>)?\s+(?:.*\bfor\s+)?([\w$]+)/;

/**
 * The one word drawn on a block in the map, or '' for none. Only declarations
 * are labelled: a type, a function or method, or a top-level value. Those
 * names are what tells a reader what the file contains. Control flow (if, for,
 * switch), anonymous functions and nested variables get no word; their
 * nesting already shows as shade.
 *
 * Language servers decorate symbol names, so those are reduced to the bare
 * identifier: `Cart::total() const` and `item_cost(const struct item *)` (C,
 * C++), `impl Priced for Item` (Rust), `order.items.map() callback`
 * (TypeScript), `__unnamed_enum_0401_1` (an anonymous C enum).
 */
function labelOf(block, depth) {
  if (block.kind === 'block') return '';
  if (!block.symbol) return block.kind === 'value' || block.name === 'callback' ? '' : block.name;
  const name = block.name.trim();
  if (/callback$|^[<(]|^__unnamed|anonymous/i.test(name)) return '';
  const impl = IMPL.exec(name);
  if (impl) return impl[1];
  if (block.kind === 'value' && depth > 0) return '';
  const path = name.split('(')[0].replace(/<[^<>]*>/g, '').trim();
  const words = path.split(/::|[.\s]+/).filter((w) => /^[\w$~]+$/.test(w));
  return words.length ? words[words.length - 1] : '';
}

/**
 * @param {string[]} lines
 * @param {any[]} [symbols] result of vscode.executeDocumentSymbolProvider
 * @param {string} [languageId] VS Code language id of the document, when known
 * @returns {{blocks: {start:number,end:number,kind:string,name:string,label:string,depth:number,parent:number}[], lineBlock: number[]}}
 *   blocks in document order with depth and parent index; lineBlock[i] is the
 *   innermost block containing line i, or -1.
 */
function buildStructure(lines, symbols, languageId) {
  const named = symbolBlocks(symbols);
  // A brace block that is just the body of a symbol (same last line) is the symbol itself.
  const isBody = (b) => named.some((s) => s.end === b.end && s.start <= b.start);
  const all = named.concat(braceBlocks(lines, languageId).filter((b) => !isBody(b)));
  // An indentation language with no symbols (no language extension): read the indentation.
  if (!named.length && (!languageId || INDENT_LANGUAGES.has(languageId))) all.push(...indentBlocks(lines));
  all.sort((a, b) => a.start - b.start || b.end - a.end);
  // Two symbols over exactly the same lines are one thing with two names, as
  // in C's `typedef struct cart { ... } cart_t;`. Keep the outer name and take
  // the more specific category.
  const SPECIFIC = new Set(['class', 'struct', 'enum']);
  for (let i = all.length - 1; i > 0; i--) {
    const outer = all[i - 1];
    const inner = all[i];
    if (!outer.symbol || !inner.symbol || outer.start !== inner.start || outer.end !== inner.end) continue;
    if (SPECIFIC.has(inner.kind)) outer.kind = inner.kind;
    all.splice(i, 1);
  }

  const blocks = [];
  const stack = [];
  for (const b of all) {
    if (b.end >= lines.length) b.end = lines.length - 1;
    while (stack.length && blocks[stack[stack.length - 1]].end < b.end) stack.pop();
    const parent = stack.length ? stack[stack.length - 1] : -1;
    blocks.push({ ...b, depth: stack.length, parent, label: labelOf(b, stack.length) });
    stack.push(blocks.length - 1);
  }
  const lineBlock = new Array(lines.length).fill(-1);
  // Document order puts children after parents, so the innermost block wins.
  blocks.forEach((b, index) => {
    for (let i = b.start; i <= b.end; i++) lineBlock[i] = index;
  });
  return { blocks, lineBlock };
}

module.exports = { buildStructure, braceBlocks, describeBlock, guessKind, guessName };
