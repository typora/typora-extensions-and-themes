export function indexWarning(state) {
  if (!state.incomplete) return undefined;
  return { indexed: state.records.length, ...state.scanIssues };
}
