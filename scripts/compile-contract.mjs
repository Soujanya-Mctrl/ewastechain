import {readFileSync} from "node:fs";
import solc from "solc";

export function compileContract() {
  const sourcePath = new URL("../contracts/EWastePassport.sol", import.meta.url);
  const input = {
    language: "Solidity",
    sources: {"EWastePassport.sol": {content: readFileSync(sourcePath, "utf8")}},
    settings: {
      evmVersion: "shanghai",
      optimizer: {enabled: true, runs: 200},
      outputSelection: {"*": {"*": ["abi", "evm.bytecode.object"]}},
    },
  };
  const output = JSON.parse(solc.compile(JSON.stringify(input), {
    import(path) {
      try {
        return {contents: readFileSync(new URL(`../node_modules/${path}`, import.meta.url), "utf8")};
      } catch {
        return {error: `Import not found: ${path}`};
      }
    },
  }));
  const errors = output.errors?.filter(({severity}) => severity === "error") ?? [];
  if (errors.length) throw new Error(errors.map(({formattedMessage}) => formattedMessage).join("\n"));
  const artifact = output.contracts["EWastePassport.sol"].EWastePassport;
  return {abi: artifact.abi, bytecode: `0x${artifact.evm.bytecode.object}`};
}
