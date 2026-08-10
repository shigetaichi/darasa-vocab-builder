// scripts/build-vocab/extract.mjs
//
// MDX の <Flashcards> / <WordMatch> の props から教材語彙を抜き出す。
//
// ⚠️ **MDX は書き換えない**（CLAUDE.md A-5）。QuestionId.ts が問題文の内容ハッシュで
//    ID を作っているので、編集すると過去の回答が失効し WordMatch の出題が壊れる。
//    この抽出器は読むだけである。
//
// 正規表現で props を切り出すと、入れ子の波括弧や文字列中の `]}` で壊れる。
// acorn + acorn-jsx で JSX 要素として構文解析し、AST から静的に値を取り出す。
// eval も new Function も使わない。

import fs from 'node:fs';
import path from 'node:path';
import * as acorn from 'acorn';
import jsx from 'acorn-jsx';

const JsxParser = acorn.Parser.extend(jsx());

/** 抽出対象のコンポーネント。ここに無いものは見ない */
const COMPONENTS = ['Flashcards', 'WordMatch'];

/**
 * AST のノードを静的に評価する。リテラル・配列・オブジェクトだけを許す。
 * 関数呼び出しや変数参照が出てきたら例外にする（黙って undefined にしない）。
 */
function staticValue(node) {
  switch (node.type) {
    case 'Literal':
      return node.value;
    case 'ArrayExpression':
      return node.elements.map((el) => {
        if (el === null) throw new Error('配列に穴がある');
        return staticValue(el);
      });
    case 'ObjectExpression': {
      const out = {};
      for (const prop of node.properties) {
        if (prop.type !== 'Property' || prop.computed) {
          throw new Error(`対応していないプロパティ: ${prop.type}`);
        }
        const key = prop.key.type === 'Identifier' ? prop.key.name : prop.key.value;
        out[key] = staticValue(prop.value);
      }
      return out;
    }
    case 'TemplateLiteral':
      if (node.expressions.length > 0) throw new Error('テンプレートに式が埋まっている');
      return node.quasis[0].value.cooked;
    default:
      throw new Error(`静的に評価できない式: ${node.type}`);
  }
}

/** JSX 要素の名前を取り出す（<Foo.Bar> のような形は対象外なので名前だけ見る） */
function elementName(node) {
  const name = node.openingElement?.name;
  return name && name.type === 'JSXIdentifier' ? name.name : null;
}

/**
 * 1ファイルから語彙項目を抜き出す。
 *
 * 返り値の順序は **MDX に書かれている順**。card_id の採番がこの順序に依るので、
 * ここを並べ替えてはいけない（PHASE4-PLAN.md §4.1）。
 */
export function extractFromSource(source, vocabPath) {
  const items = [];

  for (const component of COMPONENTS) {
    const needle = `<${component}`;
    let from = 0;
    for (;;) {
      const at = source.indexOf(needle, from);
      if (at === -1) break;
      from = at + needle.length;

      // `<Flashcards` の直後が識別子の続きなら別コンポーネント（<FlashcardsFoo> 等）
      const after = source[at + needle.length];
      if (after && /[A-Za-z0-9_$]/.test(after)) continue;

      let node;
      try {
        node = JsxParser.parseExpressionAt(source, at, {
          ecmaVersion: 'latest',
          sourceType: 'module',
        });
      } catch (err) {
        throw new Error(`${vocabPath}: <${component}> の構文解析に失敗した: ${err.message}`);
      }
      if (elementName(node) !== component) continue;

      const attr = node.openingElement.attributes.find(
        (a) => a.type === 'JSXAttribute' && a.name.name === 'items',
      );
      // items を持たない（src= で外部 JSON を読む）用法は教材語彙ではない
      if (!attr) continue;
      if (attr.value.type !== 'JSXExpressionContainer') {
        throw new Error(`${vocabPath}: <${component} items> が式ではない`);
      }

      const value = staticValue(attr.value.expression);
      if (!Array.isArray(value)) {
        throw new Error(`${vocabPath}: <${component} items> が配列ではない`);
      }

      for (const [index, item] of value.entries()) {
        if (typeof item?.arabic !== 'string') {
          throw new Error(`${vocabPath}: ${component}[${index}] に arabic がない`);
        }
        items.push({
          vocabPath,
          component,
          offset: at,
          index,
          arabic: item.arabic,
          translation: typeof item.translation === 'string' ? item.translation : null,
          detail: typeof item.detail === 'string' ? item.detail : null,
        });
      }
    }
  }

  // ファイル内では出現位置の順に並べる（Flashcards が先、WordMatch が後になる）
  items.sort((a, b) => a.offset - b.offset || a.index - b.index);
  return items;
}

/** ディレクトリを再帰的に走査して .mdx / .md を集める。パス昇順で返す */
export function listVocabFiles(root) {
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
    )) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.mdx?$/.test(entry.name)) out.push(full);
    }
  };
  walk(root);
  return out.sort();
}

/**
 * docs/vocabulary/ 全体から語彙項目を抜き出す。
 * ファイルはパス昇順、ファイル内は出現順。**この順序が card_id の採番の土台になる。**
 */
export function extractAll(vocabRoot) {
  const files = listVocabFiles(vocabRoot);
  const items = [];
  const sources = [];
  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    // "topics/07-colors" のような、拡張子を落とした相対パス
    const vocabPath = path.relative(vocabRoot, file).replace(/\.mdx?$/, '');
    sources.push({ vocabPath, source });
    items.push(...extractFromSource(source, vocabPath));
  }
  return { items, sources, files };
}
