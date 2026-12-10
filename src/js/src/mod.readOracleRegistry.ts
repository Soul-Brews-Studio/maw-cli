// Kept for tools that import this file by name (purrbot before #75): the code lives in sdk.ts now.
// readOracleRegistry returns every row as written; sdk.readRegistry is the deduplicated view `maw locate` uses.
export { registryPath as oracleRegistryPath, readRegistryRows as readOracleRegistry } from "./sdk";
