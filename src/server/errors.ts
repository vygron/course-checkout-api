/** A mistake the person can fix. Its message is shown to them; every other error is logged instead. */
export class UserError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}
