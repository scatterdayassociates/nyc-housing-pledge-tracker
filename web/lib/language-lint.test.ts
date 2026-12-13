import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { lintSource } from "@/lib/language-lint";

const ROOT = join(__dirname, "..");

describe("language lint finds what it should", () => {
  it.each([
    ["JSX text", `export const A = () => <p>Built by HPD</p>;`, "HPD"],
    ["a fiscal year short form", `export const A = () => <p>FY27 starts</p>;`, "FY"],
    ["a string literal", `const label = "Homes under 60 percent AMI";`, "AMI"],
    ["a plural short form", `const label = "the AMIs";`, "AMI"],
    ["the percent sign", `export const A = () => <span>25%</span>;`, "%"],
    ["a template literal", "const t = `${n}% of homes`;", "%"],
    ["an aria label", `export const A = () => <button aria-label="Open ULURP info" />;`, "ULURP"],
    ["a title attribute", `export const A = () => <abbr title="NYCHA">x</abbr>;`, "NYCHA"],
    ["a metadata description", `export const metadata = { description: "NYC homes" };`, "NYC"],
  ])("flags %s", (_name, source, match) => {
    expect(lintSource(source).map((v) => v.match)).toContain(match);
  });
});

describe("language lint skips what a person never reads", () => {
  it.each([
    ["an import", `import x from "./HPD";`],
    ["SQL in a tagged template", "const q = sql`select * from t where fy = ${a} and x like '%a%'`;"],
    ["a class name", `export const A = () => <div className="w-[50%]" />;`],
    ["a style value", "export const A = () => <div style={{ left: `${x}%` }} />;"],
    ["a link", `export const A = () => <a href="/projects?q=HPD">Projects</a>;`],
    ["a string literal type", `type K = "HPD" | "FY";`],
    ["a directive", `"use cache";`],
    ["a property name", `const m = { "FY": 1 };`],
    ["an ignored line", "const p = `%${q}%`; // language-lint-ignore: SQL pattern"],
    ["ordinary words", `export const A = () => <p>Department of Housing Preservation and Development, Fiscal Year 2027, 25 percent</p>;`],
    ["words that contain the letters", `const s = "AMIGO DOBBS Fyodor";`],
  ])("skips %s", (_name, source) => {
    expect(lintSource(source)).toEqual([]);
  });
});

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
  });
}

describe("the site's own text", () => {
  const files = ["app", "components", "lib"].flatMap((dir) => sourceFiles(join(ROOT, dir)));

  it("finds the source files", () => {
    expect(files.length).toBeGreaterThan(10);
  });

  it("uses no short forms or symbols in text a person reads", () => {
    const violations = files.flatMap((file) =>
      lintSource(readFileSync(file, "utf8"), relative(ROOT, file)),
    );
    expect(violations).toEqual([]);
  });
});
