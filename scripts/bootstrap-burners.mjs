import {mkdirSync, writeFileSync, existsSync} from "node:fs";
import {generatePrivateKey, privateKeyToAccount} from "viem/accounts";

const output = new URL("../.burners/wallets.json", import.meta.url);
if (existsSync(output)) {
  console.log("Burner wallet file already exists. No keys changed or printed.");
  process.exit(0);
}

const roles = ["deployer", "collector", "recycler", "reviewer", "resolver", "owner"];
const wallets = Object.fromEntries(roles.map((role) => {
  const privateKey = generatePrivateKey();
  return [role, {address: privateKeyToAccount(privateKey).address, privateKey}];
}));

mkdirSync(new URL("../.burners/", import.meta.url), {recursive: true});
writeFileSync(output, `${JSON.stringify(wallets, null, 2)}\n`, {encoding: "utf8", mode: 0o600});
console.log("Created six isolated burner wallets in the ignored .burners directory. Private keys were not printed.");
