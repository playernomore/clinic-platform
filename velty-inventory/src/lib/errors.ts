export class LogbookLockedError extends Error {
  constructor() {
    super("Logbook export is not included in this plan.");
    this.name = "LogbookLockedError";
  }
}
