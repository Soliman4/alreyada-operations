// @ts-check

/**
 * @typedef {import("../generated/api").CartTransformRunInput} CartTransformRunInput
 * @typedef {import("../generated/api").CartTransformRunResult} CartTransformRunResult
 */

/**
 * @type {CartTransformRunResult}
 */
const NO_CHANGES = {
  operations: [],
};

/**
 * @param {CartTransformRunInput} input
 * @returns {CartTransformRunResult}
 */
export function cartTransformRun(input) {

  // ============================================================
  // VALU
  // ============================================================

  const valuSelected =
    input.cart.attribute?.value === 'true';

  if (!valuSelected) {
    return NO_CHANGES;
  }

  const operations = [];

  // ============================================================
  // LINES
  // ============================================================

  for (const line of input.cart.lines) {

    const merchandise = line.merchandise;

    if (
      !merchandise ||
      merchandise.__typename !== 'ProductVariant'
    ) {
      continue;
    }

    // ==========================================================
    // HYDROGEN ONLY
    // ==========================================================

    if (merchandise.inAnyCollection !== true) {
      continue;
    }

    // ==========================================================
    // CURRENT PRICE
    // ==========================================================

    const currentPrice =
      line.cost.amountPerQuantity?.amount;

    // ==========================================================
    // ORIGINAL / REGULAR PRICE
    // ==========================================================

    const regularPrice =
      line.cost.compareAtAmountPerQuantity?.amount;

    // ==========================================================
    // DEBUG
    // ==========================================================

    console.log(
      'VALU TRANSFORM',
      JSON.stringify({
        variant: merchandise.id,
        currentPrice,
        regularPrice,
        hydrogen: merchandise.inAnyCollection,
      })
    );

    // ==========================================================
    // NO REGULAR PRICE
    // ==========================================================

    if (!regularPrice) {
      continue;
    }

    // ==========================================================
    // ALREADY REGULAR
    // ==========================================================

    if (currentPrice === regularPrice) {
      continue;
    }

    // ==========================================================
    // UPDATE PRICE
    // ==========================================================

    operations.push({
      lineUpdate: {
        cartLineId: line.id,

        price: {
          adjustment: {
            fixedPricePerUnit: {
              amount: regularPrice,
            },
          },
        },
      },
    });
  }

  return operations.length
    ? { operations }
    : NO_CHANGES;
}