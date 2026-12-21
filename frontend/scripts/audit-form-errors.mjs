import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const destination = path.join(root, "docs/form-error-inventory.json");
const entries = [];
const violations = [];
const controlNames = new Set(["input", "textarea", "select", "Input", "Select", "SearchInput", "FilePicker", "LocationPicker", "MotionCheckbox"]);
const feedbackNames = new Set(["ErrorMessage", "InlineAlert", "StateFeedback", "ErrorState", "ConflictRecoveryPanel", "TransientRecoveryState"]);

function scan(directory) {
  for (const item of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, "en"))) {
    const filename = path.join(directory, item.name);
    if (item.isDirectory()) { scan(filename); continue; }
    if (!/\.(tsx?|css)$/.test(filename) || /\.test\.tsx?$/.test(filename)) continue;
    const source = fs.readFileSync(filename, "utf8");
    const file = path.relative(root, filename).replaceAll("\\", "/");
    // Every source file is represented, even when its error UI uses an unfamiliar name.
    // This deliberately requires review for changes that heuristic categories cannot infer.
    entries.push({ key: `${file}:source-file:${createHash("sha256").update(source.replace(/\r\n/g, "\n")).digest("hex").slice(0, 16)}`, file, category: "source-file", evidence: "Review this file together with its classified controls, handlers and feedback points." });
    if (filename.endsWith(".css")) continue;
    const ast = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true, filename.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const occurrences = new Map();
    const controls = [];
    const fields = [];
    const toastFunctions = new Set();
    const iconNames = new Set(["svg"]);
    function discover(node) {
      if (ts.isImportDeclaration(node) && node.moduleSpecifier.getText(ast).includes("lucide-react")) {
        const imports = node.importClause?.namedBindings;
        if (imports && ts.isNamedImports(imports)) for (const item of imports.elements) iconNames.add(item.name.text);
      }
      if (ts.isVariableDeclaration(node) && node.initializer && ts.isCallExpression(node.initializer) && /^(useToast|useFeedbackToast)$/.test(node.initializer.expression.getText(ast))) toastFunctions.add(node.name.getText(ast));
      ts.forEachChild(node, discover);
    }
    discover(ast);
    const add = (node, category, details = {}) => {
      const text = node.getText(ast).replace(/\s+/g, " ");
      const digest = createHash("sha256").update(text).digest("hex").slice(0, 16);
      const key = `${file}:${category}:${digest}`;
      const occurrence = (occurrences.get(key) ?? 0) + 1;
      occurrences.set(key, occurrence);
      entries.push({ key: `${key}:${occurrence}`, file, category, ...details, evidence: text.slice(0, 220) });
    };
    function visit(node) {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const name = node.tagName.getText(ast);
        const attributes = node.attributes.properties;
        const attr = key => attributes.find(a => a.name?.getText(ast) === key)?.initializer?.getText(ast);
        if (name === "form" || name === "Form") {
          add(node, "form-boundary", { handler: attr("onSubmit") ?? null });
          if (name === "form" && file !== "components/Form.tsx") violations.push(`${file}: use Form so submissions share the synchronous request lock.`);
        }
        if (controlNames.has(name)) {
          const describedBy = attr("aria-describedby") ?? attr("describedBy") ?? "";
          const validationBinding = attributes.some(attribute => ts.isJsxSpreadAttribute(attribute) && /\.props\(/.test(attribute.expression.getText(ast)));
          controls.push({ describedBy, invalid: !!(attr("aria-invalid") ?? attr("invalid")), validationBinding, id: attr("id")?.replaceAll('"', "") });
          add(node, "control", { component: name, id: attr("id") ?? null, describedBy: describedBy || null, validationBinding });
        }
        if (feedbackNames.has(name)) {
          const kind = name === "ErrorMessage" ? (attr("kind") ?? '"form"').replaceAll('"', "") : "region-or-status";
          add(ts.isJsxOpeningElement(node) ? node.parent : node, name === "ErrorMessage" ? `${kind}-error` : kind, { component: name, id: attr("id") ?? null, variant: attr("variant") ?? null });
          if (name === "ErrorMessage") {
            if (kind === "field" && attr("id")?.startsWith('"')) fields.push(attr("id").slice(1, -1));
            if (kind === "field" && !attr("id")) violations.push(`${file}: field ErrorMessage needs an id.`);
            if (attr("className")?.includes("inline-alert")) violations.push(`${file}: ErrorMessage cannot use inline-alert styles.`);
            let outer = node.parent;
            if (outer && ts.isJsxElement(outer)) {
              let parent = outer.parent;
              while (parent && ts.isParenthesizedExpression(parent)) parent = parent.parent;
              if (kind === "field" && parent && (ts.isConditionalExpression(parent) || ts.isBinaryExpression(parent))) violations.push(`${file}: keep field ErrorMessage mounted when empty.`);
              function check(child) {
                if ((ts.isJsxOpeningElement(child) || ts.isJsxSelfClosingElement(child)) && (["strong", "b"].includes(child.tagName.getText(ast)) || iconNames.has(child.tagName.getText(ast)))) violations.push(`${file}: form errors must be plain, normal-weight text.`);
                ts.forEachChild(child, check);
              }
              ts.forEachChild(outer, check);
            }
          }
          if (name === "InlineAlert" && (attr("variant")?.includes('"error"') || attr("variant")?.includes("'error'"))) {
            let parent = node.parent;
            while (parent) {
              if (ts.isJsxElement(parent) && ["form", "Form"].includes(parent.openingElement.tagName.getText(ast))) { violations.push(`${file}: form error still uses InlineAlert.`); break; }
              parent = parent.parent;
            }
          }
        }
      }
      if (ts.isCatchClause(node)) add(node, "failure-handler");
      if (ts.isJsxExpression(node) && node.expression) {
        const expression = node.expression;
        const condition = ts.isConditionalExpression(expression) ? expression.condition : ts.isBinaryExpression(expression) && expression.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ? expression.left : null;
        if (condition && /error|invalid|failure/i.test(condition.getText(ast))) add(node, "conditional-error-render");
      }
      if (ts.isCallExpression(node)) {
        const call = node.expression.getText(ast);
        if (ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "catch") add(node, "promise-failure-handler");
        if (/^set\w*Error(?:s|Message)?$/.test(call) && node.arguments.length && !['""', "null", "{}"].includes(node.arguments[0].getText(ast))) add(node, "error-state-write");
        if (toastFunctions.has(call)) add(node, "toast", { caller: call });
      }
      ts.forEachChild(node, visit);
    }
    visit(ast);
    for (const id of fields) {
      const linked = controls.filter(control => control.describedBy.match(/[A-Za-z0-9_-]+/g)?.includes(id) || control.validationBinding && `${control.id}-error` === id);
      if (!linked.length) violations.push(`${file}: field ${id} has no discoverable aria-describedby/validation.props binding.`);
      else if (linked.some(control => !control.invalid && !control.validationBinding)) violations.push(`${file}: field ${id} has a linked control without aria-invalid.`);
    }
  }
}

for (const folder of ["app", "components", "lib"]) scan(path.join(root, folder));
const inventory = { version: 1, coverage: "Static source inventory; browser verification is grouped by behavior, not every API branch.", entries };
if (violations.length) {
  console.error([...new Set(violations)].join("\n"));
  process.exitCode = 1;
} else if (process.argv.includes("--write")) {
  fs.writeFileSync(destination, JSON.stringify(inventory, null, 2) + "\n");
  console.log(`Wrote ${entries.length} inventory entries. Review the inventory diff before accepting it.`);
} else {
  const previous = fs.existsSync(destination) ? JSON.parse(fs.readFileSync(destination, "utf8")) : { entries: [] };
  const expected = new Set(previous.entries.map(entry => entry.key));
  const actual = new Set(entries.map(entry => entry.key));
  const added = entries.filter(entry => !expected.has(entry.key));
  const removed = previous.entries.filter(entry => !actual.has(entry.key));
  if (added.length || removed.length) {
    console.error(`Unclassified/changed entries: ${added.length}; stale entries: ${removed.length}. Review source changes, then run npm run audit:errors:update.`);
    for (const entry of added.slice(0, 12)) console.error(`+ ${entry.file} (${entry.category}): ${entry.evidence}`);
    for (const entry of removed.slice(0, 12)) console.error(`- ${entry.file} (${entry.category})`);
    process.exitCode = 1;
  } else console.log(`Error audit passed: ${entries.length} entries; no unclassified or stale source points.`);
}
