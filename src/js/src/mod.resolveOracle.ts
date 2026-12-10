// Kept for tools that import this file by name (purrbot before #75): the code lives in sdk.ts now.
// resolveOracle never applies preferred orgs; sdk.locate / sdk.resolve do.
import { resolve, type LocateResult, type Oracle } from "./sdk";

export type Resolution = LocateResult;

export function resolveOracle(oracles: Oracle[], target: string): Resolution {
  return resolve(oracles, target, []);
}
