export class OpenClawGatewayError extends Error {
  /** @param {string} message @param {string | null} [reasonKey] */
  constructor(message, reasonKey = null) {
    super(message);
    this.name = 'OpenClawGatewayError';
    this.reasonKey = reasonKey;
  }
}
