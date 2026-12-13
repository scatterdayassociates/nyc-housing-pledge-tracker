// The language lint: finds short forms and symbols in text a person reads.
//
// It parses source files with the TypeScript compiler and checks JSX text and string literals.
// It skips what a person never reads: imports, SQL in tagged templates, class names, links,
// keys and ids, style values, string types and directives. A line marked with the comment
// "language-lint-ignore" is skipped too; use it only for code strings such as SQL patterns.

import ts from "typescript";

/** Written out in full everywhere on the site; see CLAUDE.md, writing rules. */
const BLOCKED = new RegExp(
  String.raw`(?<![A-Za-z])(HPD|DOB|DCP|AMI|FY|ULURP|CEQR|NYCHA|NYC|HDFC|HDC|MIH)(?=s?(?![A-Za-z]))|%`,
  "g",
);

/** JSX attributes whose values a person never reads as text. */
const CODE_ATTRIBUTES = new Set([
  "className",
  "href",
  "src",
  "key",
  "id",
  "style",
  "popoverTarget",
  "popoverTargetAction",
  "popover",
  "htmlFor",
  "type",
  "rel",
  "target",
  "name",
  "value",
  "defaultValue",
  "dateTime",
  "role",
  "method",
  "action",
  "prefetch",
  "scroll",
  "autoComplete",
  "inputMode",
  "enterKeyHint",
  "form",
  "headers",
  "scope",
  "viewBox",
  "d",
  "fill",
  "stroke",
  "strokeWidth",
  "transform",
  "patternUnits",
  "patternTransform",
  "width",
  "height",
  "x",
  "y",
  "x1",
  "x2",
  "y1",
  "y2",
  "aria-controls",
  "aria-describedby",
  "aria-labelledby",
  "aria-hidden",
  "data-testid",
]);

export type Violation = { file: string; line: number; text: string; match: string };

function isDirective(node: ts.Node): boolean {
  return ts.isExpressionStatement(node.parent) && ts.isStringLiteral(node) && /^use /.test(node.text);
}

function skipSubtree(node: ts.Node): boolean {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return true;
  if (ts.isTaggedTemplateExpression(node)) return true; // SQL
  if (ts.isTypeNode(node)) return true; // types, including string literal types
  if (ts.isJsxAttribute(node)) {
    const name = node.name.getText();
    return CODE_ATTRIBUTES.has(name) || name.startsWith("data-");
  }
  if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) return true;
  return false;
}

/** Find blocked words in one source file's user-facing text. */
export function lintSource(source: string, file = "snippet.tsx"): Violation[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const lines = source.split("\n");
  const violations: Violation[] = [];

  const check = (node: ts.Node, text: string) => {
    const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line;
    if (lines[line]?.includes("language-lint-ignore")) return;
    for (const match of text.matchAll(BLOCKED)) {
      violations.push({ file, line: line + 1, text: text.trim().slice(0, 120), match: match[0] });
    }
  };

  const visit = (node: ts.Node) => {
    if (skipSubtree(node)) return;
    if (ts.isJsxText(node)) {
      check(node, node.text);
    } else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      const parent = node.parent;
      const isPropertyName =
        (ts.isPropertyAssignment(parent) || ts.isPropertySignature(parent)) && parent.name === node;
      const isElementKey = ts.isElementAccessExpression(parent) && parent.argumentExpression === node;
      if (!isDirective(node) && !isPropertyName && !isElementKey) check(node, node.text);
    } else if (ts.isTemplateExpression(node)) {
      check(node, node.head.text);
      for (const span of node.templateSpans) check(span, span.literal.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return violations;
}
