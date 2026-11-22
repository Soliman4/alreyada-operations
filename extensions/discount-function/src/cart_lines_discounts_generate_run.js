import {
  DiscountClass,
  ProductDiscountSelectionStrategy,
} from '../generated/api';

/**
 * @typedef {import("../generated/api").CartInput} RunInput
 * @typedef {import("../generated/api").CartLinesDiscountsGenerateRunResult} CartLinesDiscountsGenerateRunResult
 */

/**
 * @param {RunInput} input
 * @returns {CartLinesDiscountsGenerateRunResult}
 */

export function cartLinesDiscountsGenerateRun(input) {
  if (!input.cart.lines.length) {
    return { operations: [] };
  }

  // Only run when the discount supports product discounts
  if (!input.discount.discountClasses.includes(DiscountClass.Product)) {
    return { operations: [] };
  }

  const candidates = input.cart.lines.map((line) => {
    const isSpecialCollection =
      line.merchandise.__typename === 'ProductVariant' &&
      line.merchandise.product.inAnyCollection === true;

    const percentage = isSpecialCollection ? 5 : 15;

    return {
      message: isSpecialCollection
        ? 'RS15 - 5% OFF'
        : 'RS15 - 15% OFF',

      targets: [
        {
          cartLine: {
            id: line.id,
          },
        },
      ],

      value: {
        percentage: {
          value: percentage,
        },
      },
    };
  });

  return {
    operations: [
      {
        productDiscountsAdd: {
          candidates,
          selectionStrategy: ProductDiscountSelectionStrategy.All,
        },
      },
    ],
  };
}