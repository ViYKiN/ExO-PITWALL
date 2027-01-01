const safeCode = value => typeof value === "string" && /^[a-z][a-z0-9_]{0,63}$/.test(value) ? value : "unknown";
const safeStatus = value => Number.isInteger(value) && value >= 400 && value <= 599 ? value : null;

export function betaInviteFailure(error) {
  const code = safeCode(error?.code);
  const status = safeStatus(error?.status);
  let message;
  if (["email_exists", "user_already_exists"].includes(code)) message = "An Auth account already exists for this address. Check Auth Users before retrying.";
  else if (code === "over_email_send_rate_limit" || code === "over_request_rate_limit" || status === 429) message = "Auth is rate limiting invitations. Wait for the limit to clear before retrying.";
  else if (["email_address_not_authorized", "email_address_invalid"].includes(code)) message = "Auth rejected this recipient address. Check the email provider restrictions and address.";
  else if (code === "email_provider_disabled") message = "Auth email delivery is disabled. Check the email provider configuration.";
  else if (["email_send_failed", "smtp_error", "email_delivery_failed"].includes(code)) message = "Auth could not deliver the invitation email. Check the email provider configuration and delivery logs.";
  else message = `Auth rejected the invitation (code: ${code}; HTTP status: ${status ?? "unknown"}). Check Auth email delivery and project limits before retrying.`;
  return {code, status, message};
}
