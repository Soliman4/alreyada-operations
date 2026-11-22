// @ts-check

/**
 * @typedef {import("../generated/api").CartValidationsGenerateRunInput} CartValidationsGenerateRunInput
 * @typedef {import("../generated/api").CartValidationsGenerateRunResult} CartValidationsGenerateRunResult
 */

/**
 * @param {CartValidationsGenerateRunInput} input
 * @returns {CartValidationsGenerateRunResult}
 */
export function cartValidationsGenerateRun(input) {

  const valuSelected =
    input.cart.valuSelected?.value === "true";

  const sixMonthsSelected =
    input.cart.sixMonthsSelected?.value === "true";

  const valuConfirmed =
    input.cart.valuConfirmed?.value === "true";

  const sixMonthsConfirmed =
    input.cart.sixMonthsConfirmed?.value === "true";

  const errors = [];

  console.log(
    "CHECKOUT VALIDATION:",
    JSON.stringify({
      valuSelected,
      sixMonthsSelected,
      valuConfirmed,
      sixMonthsConfirmed,
    })
  );

  // ============================================================
  // VALU
  // ============================================================

  if (valuSelected && !valuConfirmed) {
    errors.push({
      message:
        "الدفع بالتقسيط ValU. من فضلك اضغط تأكيد التقسيط ValU للمتابعة.",
      target: "$.cart",
    });
  }

  // ============================================================
  // 6 MONTHS
  // ============================================================

  if (sixMonthsSelected && !sixMonthsConfirmed) {
    errors.push({
      message:
        "الدفع بالتقسيط 6 شهور. من فضلك اضغط تأكيد التقسيط للمتابعة.",
      target: "$.cart",
    });
  }

  return {
    operations: [
      {
        validationAdd: {
          errors,
        },
      },
    ],
  };
}