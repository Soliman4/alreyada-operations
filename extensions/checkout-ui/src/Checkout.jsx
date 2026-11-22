import '@shopify/ui-extensions/preact';
import {render} from 'preact';
import {useEffect, useState} from 'preact/hooks';



export default async () => {
  render(<Extension />, document.body);
};

function PaymentExtension() {
  // ============================================================
  // SHOPIFY CHECKOUT API
  // ============================================================

  const selectedPaymentOptions = shopify.selectedPaymentOptions;
  const lines = shopify.lines;
  const cost = shopify.cost;
  const buyerIdentity = shopify.buyerIdentity;
  const shippingAddress = shopify.shippingAddress;

  // ============================================================
  // STATE
  // ============================================================

  const [isSubmittingInstallment, setIsSubmittingInstallment] =
    useState(false);

  const [installmentError, setInstallmentError] = useState('');
  const [redirectUrl, setRedirectUrl] = useState('');
  const [redirectType, setRedirectType] = useState('');

  // ============================================================
  // CURRENT VALUES
  // ============================================================

  const payments = selectedPaymentOptions?.value || [];
  const cartLines = lines?.value || [];

  // ============================================================
  // PAYMENT HANDLES
  // ============================================================

 const VALU_PAYMENT_HANDLE =
    'custom-manual-payment-1a06632a6f317cd27bd20312b375f718';

  const SIX_MONTHS_PAYMENT_HANDLES = [
    'custom-manual-payment-تقسيط 6 شهور تربل زيرو',
    'custom-manual-payment-3fe00228f2ce44d443eeee8c6ce41a66',
  ];


  const INSTALLMENT_PAYMENT_HANDLES = [
    VALU_PAYMENT_HANDLE,
    ...SIX_MONTHS_PAYMENT_HANDLES,
  ];

  // ============================================================
  // DETECT SELECTED PAYMENT METHOD
  // ============================================================

  const isValuSelected = payments.some(
    (payment) =>
      payment?.type === 'manualPayment' &&
      payment?.handle === VALU_PAYMENT_HANDLE
  );

  const isSixMonthsSelected = payments.some(
    (payment) =>
      payment?.type === 'manualPayment' &&
      SIX_MONTHS_PAYMENT_HANDLES.includes(payment?.handle)
  );

  const isInstallmentSelected = payments.some(
    (payment) =>
      payment?.type === 'manualPayment' &&
      INSTALLMENT_PAYMENT_HANDLES.includes(payment?.handle)
  );

  console.log('========== INSTALLMENT CHECKOUT ==========');
  console.log('PAYMENTS:', JSON.stringify(payments, null, 2));
  console.log('INSTALLMENT SELECTED:', isInstallmentSelected);
  console.log('VALU SELECTED:', isValuSelected);
  console.log('6 MONTHS SELECTED:', isSixMonthsSelected);

  // ============================================================
  // CURRENT PAYMENT KEY
  // ============================================================

  const currentPaymentKey = isValuSelected
    ? 'valu'
    : isSixMonthsSelected
      ? '6_months'
      : 'normal';

  // ============================================================
  // RESET REDIRECT WHEN PAYMENT METHOD CHANGES
  // ============================================================

  useEffect(() => {
    setRedirectUrl('');
    setRedirectType('');
    setInstallmentError('');
    setIsSubmittingInstallment(false);

    async function resetInstallmentConfirmation() {
      try {
        await shopify.applyAttributeChange({
          type: 'updateAttribute',
          key: 'valu_confirmed',
          value: 'false',
        });

        await shopify.applyAttributeChange({
          type: 'updateAttribute',
          key: 'six_months_confirmed',
          value: 'false',
        });

        console.log('INSTALLMENT CONFIRMATION RESET');
      } catch (error) {
        console.error(
          'FAILED TO RESET INSTALLMENT CONFIRMATION:',
          error
        );
      }
    }

    resetInstallmentConfirmation();
  }, [currentPaymentKey]);

  // ============================================================
  // SYNC PAYMENT STATE TO CART ATTRIBUTES
  // ============================================================

  useEffect(() => {
    async function syncPaymentState() {
      try {
        const valuValue = isValuSelected ? 'true' : 'false';
        const sixMonthsValue = isSixMonthsSelected ? 'true' : 'false';

        console.log('SYNC PAYMENT STATE:', {
          valu_selected: valuValue,
          six_months_selected: sixMonthsValue,
        });

        const valuResult = await shopify.applyAttributeChange({
          type: 'updateAttribute',
          key: 'valu_selected',
          value: valuValue,
        });

        console.log('VALU ATTRIBUTE UPDATED:', valuResult);

        const sixMonthsResult = await shopify.applyAttributeChange({
          type: 'updateAttribute',
          key: 'six_months_selected',
          value: sixMonthsValue,
        });

        console.log('6 MONTHS ATTRIBUTE UPDATED:', sixMonthsResult);

        await shopify.applyAttributeChange({
          type: 'updateAttribute',
          key: 'valu_confirmed',
          value: 'false',
        });

        await shopify.applyAttributeChange({
          type: 'updateAttribute',
          key: 'six_months_confirmed',
          value: 'false',
        });

        console.log('INSTALLMENT CONFIRMATION CLEARED');
      } catch (error) {
        console.error(
          'FAILED TO UPDATE PAYMENT ATTRIBUTES:',
          error
        );
      }
    }

    syncPaymentState();
  }, [isValuSelected, isSixMonthsSelected]);

  // ============================================================
  // GET FINAL CHECKOUT TOTAL
  // INCLUDING SHIPPING
  // ============================================================

  function getFinalInstallmentAmount(
    checkoutCost,
    checkoutLines
  ) {
    // ------------------------------------------------------------
    // SHIPPING
    // ------------------------------------------------------------

    const shipping = Number(
      checkoutCost?.totalShippingAmount?.value?.amount ||
      checkoutCost?.totalShippingAmount?.amount ||
      0
    );

    // ------------------------------------------------------------
    // CART LINES TOTAL
    // ------------------------------------------------------------

    const linesTotal = checkoutLines.reduce(
      (sum, line) => {
        const lineTotal = Number(
          line?.cost?.totalAmount?.amount || 0
        );

        return sum + lineTotal;
      },
      0
    );

    console.log(
      '========== INSTALLMENT TOTAL DEBUG =========='
    );

    console.log('LINES TOTAL:', linesTotal);
    console.log('SHIPPING:', shipping);
    console.log('SHOPIFY COST:', checkoutCost);

    // ------------------------------------------------------------
    // FINAL TOTAL
    // ------------------------------------------------------------

    const finalTotal = linesTotal + shipping;

    console.log(
      'FINAL INSTALLMENT TOTAL:',
      finalTotal
    );

    if (finalTotal <= 0) {
      throw new Error(
        'تعذر قراءة إجمالي الطلب. من فضلك تأكد من اختيار طريقة الشحن.'
      );
    }

    return Number(finalTotal.toFixed(2));
  }

  // ============================================================
// BUILD PAYMOB ITEMS
// PRODUCT NAMES + QUANTITIES
// TOTAL AMOUNT REMAINS THE CHECKOUT TOTAL
// ============================================================

function buildPaymobItems(checkoutLines, totalAmount) {

  if (!checkoutLines?.length) {
    throw new Error(
      'لم يتم العثور على منتجات في Checkout.'
    );
  }

  const totalPiastres = Math.round(
    totalAmount * 100
  );

  // ------------------------------------------------------------
  // TOTAL QUANTITY
  // ------------------------------------------------------------

  const totalQuantity = checkoutLines.reduce(
    (sum, line) =>
      sum + Number(line?.quantity || 1),
    0
  );

  if (totalQuantity <= 0) {
    throw new Error(
      'إجمالي كمية المنتجات غير صحيح.'
    );
  }

  // ------------------------------------------------------------
  // BASE PRICE PER UNIT
  // ------------------------------------------------------------

  const baseUnitAmount = Math.floor(
    totalPiastres / totalQuantity
  );

  let remaining =
    totalPiastres -
    (baseUnitAmount * totalQuantity);

  // ------------------------------------------------------------
  // BUILD ITEMS
  // ------------------------------------------------------------

  const items = checkoutLines.map(
    (line) => {

      const quantity = Number(
        line?.quantity || 1
      );

      const title =
        String(
          line?.merchandise?.title ||
          line?.merchandise?.product?.title ||
          'Product'
        );

      // Give the remainder to the first unit
      // so the final total matches exactly.

      const extra =
        remaining > 0
          ? 1
          : 0;

      const unitAmount =
        baseUnitAmount + extra;

      remaining -=
        extra * quantity;

      return {
        name:
          title.substring(0, 49),

        amount:
          unitAmount,

        description:
          `${title} - الكمية: ${quantity}`,

        quantity:
          quantity,
      };
    }
  );

  // ------------------------------------------------------------
  // VALIDATE TOTAL
  // ------------------------------------------------------------

  const calculatedTotal =
    items.reduce(
      (sum, item) =>
        sum +
        (item.amount * item.quantity),
      0
    );

  console.log(
    '========== PAYMOB ITEMS =========='
  );

  console.log(
    'ITEMS:',
    JSON.stringify(
      items,
      null,
      2
    )
  );

  console.log(
    'ITEMS TOTAL:',
    calculatedTotal
  );

  console.log(
    'CHECKOUT TOTAL:',
    totalPiastres
  );

  if (
    calculatedTotal !==
    totalPiastres
  ) {
    throw new Error(
      `Paymob items total (${calculatedTotal}) does not match checkout total (${totalPiastres})`
    );
  }

  return items;
}
  // ============================================================
  // NORMALIZE EGYPTIAN PHONE
  // ============================================================

  function normalizeEgyptPhone(phone) {
    let normalized = String(phone || '')
      .trim()
      .replace(/\s+/g, '');

    if (normalized.startsWith('+20')) {
      normalized = normalized.substring(3);
    }

    if (normalized.startsWith('20')) {
      normalized = normalized.substring(2);
    }

    if (normalized.startsWith('0')) {
      normalized = normalized.substring(1);
    }

    if (normalized) {
      normalized = '+20' + normalized;
    }

    return normalized;
  }

  // ============================================================
  // BUILD CUSTOMER DATA
  // ============================================================

  function getCustomerData() {
    const buyer = shopify.buyerIdentity?.value || {};
    const address = shopify.shippingAddress?.value || {};

    const firstName =
      address?.firstName ||
      buyer?.firstName ||
      'Customer';

    const lastName =
      address?.lastName ||
      buyer?.lastName ||
      'Customer';

    const email = buyer?.email || '';

    const phone = normalizeEgyptPhone(
      address?.phone ||
      buyer?.phone ||
      ''
    );

    if (!phone) {
      throw new Error(
        'رقم الهاتف غير موجود في Checkout. من فضلك أدخل رقم الهاتف أولاً.'
      );
    }

    return {
      buyer,
      address,
      firstName,
      lastName,
      email,
      phone,
    };
  }

  // ============================================================
  // BUILD BILLING DATA
  // ============================================================

  function buildBillingData(customer) {
    const address = customer.address;

    return {
      apartment: String(
        address?.address2 || '1'
      ),

      first_name: String(
        customer.firstName || 'Customer'
      ),

      last_name: String(
        customer.lastName || 'Customer'
      ),

      street: String(
        address?.address1 ||
        'Shopify Checkout'
      ),

      building: '1',

      phone_number: customer.phone,

      country: 'EG',

      email: String(
        customer.email || ''
      ),

      floor: '1',

      state: String(
        address?.province || 'Cairo'
      ),

      city: String(
        address?.city || 'Cairo'
      ),

      postal_code: String(
        address?.zip || ''
      ),
    };
  }

  // ============================================================
  // START VALU PAYMENT
  // ============================================================

  async function startValuPayment() {
    if (isSubmittingInstallment) {
      return;
    }

    setIsSubmittingInstallment(true);
    setInstallmentError('');
    setRedirectUrl('');
    setRedirectType('');

    try {
      const customer = getCustomerData();

      const checkoutLines =
        shopify.lines?.value || [];

      const checkoutCost =
        shopify.cost;

      if (!checkoutLines.length) {
        throw new Error(
          'لم يتم العثور على منتجات في Checkout.'
        );
      }

      // ----------------------------------------------------------
      // FINAL TOTAL
      // ----------------------------------------------------------

      const totalAmount =
        getFinalInstallmentAmount(
          checkoutCost,
          checkoutLines
        );

      console.log(
        'VALU FINAL TOTAL:',
        totalAmount
      );

      // ----------------------------------------------------------
      // PAYMOB ITEMS
      // IMPORTANT:
      // SEND FINAL CHECKOUT TOTAL AS ONE ITEM
      // ----------------------------------------------------------

 const paymobItems =
  buildPaymobItems(
    checkoutLines,
    totalAmount
  );

      // ----------------------------------------------------------
      // BILLING DATA
      // ----------------------------------------------------------

      const billingData =
        buildBillingData(customer);

      // ----------------------------------------------------------
      // PAYLOAD
      // ----------------------------------------------------------

      const payload = {
        installment_type: 'valu',

        payment_method: 'ValU',

        payment_handle:
          VALU_PAYMENT_HANDLE,

        payment_type: 'manualPayment',

        source: 'shopify_checkout',

        timestamp:
          new Date().toISOString(),

        amount: totalAmount,

        currency: 'EGP',

        customer: {
          first_name:
            customer.firstName,

          last_name:
            customer.lastName,

          email:
            customer.email,

          phone_number:
            customer.phone,

          extras: {
            note:
              'طلب تقسيط ValU من متجر الريادة',
          },
        },

        billing_data:
          billingData,

        items:
          paymobItems,
      };

      console.log(
        'VALU PAYLOAD:',
        JSON.stringify(
          payload,
          null,
          2
        )
      );

      // ----------------------------------------------------------
      // N8N
      // ----------------------------------------------------------

      const response = await fetch(
        'https://alreyadastore.app.n8n.cloud/webhook/Valu-checkout',
        {
          method: 'POST',

          headers: {
            'Content-Type':
              'application/json',
          },

          body:
            JSON.stringify(payload),
        }
      );

      const responseText =
        await response.text();

      if (!response.ok) {
        throw new Error(
          `ValU n8n Error ${response.status}: ${responseText}`
        );
      }

      let data;

      try {
        data =
          JSON.parse(responseText);
      } catch {
        throw new Error(
          'n8n لم يرجع JSON صحيح.'
        );
      }

if (data?.redirect_url) {
  const confirmationResult =
    await shopify.applyAttributeChange({
      type: 'updateAttribute',
      key: 'valu_confirmed',
      value: 'true',
    });

  console.log(
    'VALU CONFIRMED ATTRIBUTE UPDATED:',
    confirmationResult
  );

  setRedirectUrl(
    String(data.redirect_url)
  );

  setRedirectType('valu');

  setIsSubmittingInstallment(false);

  return;
}

throw new Error(
  'n8n لم يرجع redirect_url من Paymob.'
);
    } catch (error) {
      console.error(
        'VALU PAYMENT ERROR:',
        error
      );

      setInstallmentError(
        error?.message ||
        'حدث خطأ أثناء بدء تقسيط ValU.'
      );

      setIsSubmittingInstallment(false);
    }
  }

  // ============================================================
  // START 6 MONTHS PAYMENT
  // ============================================================

  async function startSixMonthsPayment() {
    if (isSubmittingInstallment) {
      return;
    }

    setIsSubmittingInstallment(true);
    setInstallmentError('');
    setRedirectUrl('');
    setRedirectType('');

    try {
      const customer =
        getCustomerData();

      const checkoutLines =
        shopify.lines?.value || [];

      const checkoutCost =
        shopify.cost;

      if (!checkoutLines.length) {
        throw new Error(
          'لم يتم العثور على منتجات في Checkout.'
        );
      }

      // ----------------------------------------------------------
      // FINAL TOTAL
      // ----------------------------------------------------------

      const totalAmount =
        getFinalInstallmentAmount(
          checkoutCost,
          checkoutLines
        );

      console.log(
        '6 MONTHS FINAL TOTAL:',
        totalAmount
      );

      // ----------------------------------------------------------
      // PAYMOB ITEMS
      // ----------------------------------------------------------

      const paymobItems =
      buildPaymobItems(
        checkoutLines,
        totalAmount
      );

      // ----------------------------------------------------------
      // BILLING DATA
      // ----------------------------------------------------------

      const billingData =
        buildBillingData(customer);

      // ----------------------------------------------------------
      // SELECTED PAYMENT
      // ----------------------------------------------------------

      const selectedInstallmentPayment =
        payments.find(
          (payment) =>
            payment?.type ===
              'manualPayment' &&
            SIX_MONTHS_PAYMENT_HANDLES.includes(
              payment?.handle
            )
        );

      // ----------------------------------------------------------
      // PAYLOAD
      // ----------------------------------------------------------

      const payload = {
        installment_type: '6_months',

        payment_method: 'تقسيط 6 شهور تربل زيرو',

        payment_handle:
          selectedInstallmentPayment?.handle || null,

        payment_type: 'manualPayment',

        source: 'shopify_checkout',

        timestamp: new Date().toISOString(),

        amount: totalAmount,

        currency: 'EGP',

        customer: {
          first_name: customer.firstName,
          last_name: customer.lastName,
          email: customer.email,
          phone_number: customer.phone,

          extras: {
            note: 'طلب تقسيط 6 أشهر من متجر الريادة',
          },
        },

        billing_data: billingData,

        items: paymobItems,
      };

      console.log(
        '6 MONTH PAYLOAD:',
        JSON.stringify(
          payload,
          null,
          2
        )
      );

      // ----------------------------------------------------------
      // N8N
      // ----------------------------------------------------------

      const response = await fetch(
        'https://alreyadastore.app.n8n.cloud/webhook/6month-checkout',
        {
          method: 'POST',

          headers: {
            'Content-Type':
              'application/json',
          },

          body:
            JSON.stringify(payload),
        }
      );

      const responseText =
        await response.text();

      if (!response.ok) {
        throw new Error(
          `6 Months n8n Error ${response.status}: ${responseText}`
        );
      }

      let data;

      try {
        data =
          JSON.parse(responseText);
      } catch {
        throw new Error(
          'n8n لم يرجع JSON صحيح.'
        );
      }

      if (data?.redirect_url) {
  const confirmationResult =
    await shopify.applyAttributeChange({
      type: 'updateAttribute',
      key: 'six_months_confirmed',
      value: 'true',
    });

  console.log(
    '6 MONTHS CONFIRMED ATTRIBUTE UPDATED:',
    confirmationResult
  );

  setRedirectUrl(
    String(data.redirect_url)
  );

  setRedirectType('6_months');

  setIsSubmittingInstallment(false);

  return;
}

throw new Error(
  'n8n لم يرجع redirect_url من Paymob.'
);
    } catch (error) {
      console.error(
        '6 MONTH PAYMENT ERROR:',
        error
      );

      setInstallmentError(
        error?.message ||
        'حدث خطأ أثناء بدء تقسيط 6 شهور.'
      );

      setIsSubmittingInstallment(false);
    }
  }

  // ============================================================
  // REDIRECT UI - VALU
  // ============================================================

  if (
    redirectUrl &&
    redirectType === 'valu'
  ) {
    return (
      <s-stack
        direction="block"
        gap="base"
      >
        <s-banner
          heading="تم تجهيز طلب ValU"
          tone="success"
        >
          <s-text>
            تم تجهيز عملية التقسيط عبر
            ValU بنجاح. اضغط على الزر
            التالي للانتقال إلى صفحة الدفع.
          </s-text>
        </s-banner>

        <s-button
          variant="critical"
          href={redirectUrl}
          target="_blank"
        >
          متابعة الدفع عبر ValU
        </s-button>
      </s-stack>
    );
  }

  // ============================================================
  // REDIRECT UI - 6 MONTHS
  // ============================================================

  if (
    redirectUrl &&
    redirectType === '6_months'
  ) {
    return (
      <s-stack
        direction="block"
        gap="base"
      >
        <s-banner
          heading="تم تجهيز طلب التقسيط"
          tone="success"
        >
          <s-text>
            تم تجهيز عملية التقسيط 6 شهور
            بنجاح. اضغط على الزر التالي
            للانتقال إلى صفحة الدفع.
          </s-text>
        </s-banner>

        <s-button
          variant="critical"
          href={redirectUrl}
          target="_blank"
        >
          متابعة دفع التقسيط 6 شهور
        </s-button>
      </s-stack>
    );
  }

  // ============================================================
  // VALU UI
  // ============================================================

  if (isValuSelected) {
    return (
      <s-stack
        direction="block"
        gap="base"
      >
        <s-banner
          heading="تقسيط ValU"
          tone="info"
        >
          <s-text>
            يمكنك إتمام عملية الشراء
            بالتقسيط من خلال ValU.
          </s-text>
        </s-banner>

        <s-button
          variant="critical"
          onClick={startValuPayment}
          loading={
            isSubmittingInstallment
          }
          disabled={
            isSubmittingInstallment
          }
        >
          {isSubmittingInstallment
            ? 'جاري تجهيز التقسيط...'
            : 'تأكيد التقسيط ValU'}
        </s-button>

        {installmentError && (
          <s-banner
            heading="حدث خطأ"
            tone="critical"
          >
            <s-text>
              {installmentError}
            </s-text>
          </s-banner>
        )}
      </s-stack>
    );
  }

  // ============================================================
  // 6 MONTHS UI
  // ============================================================

  if (isSixMonthsSelected) {
    return (
      <s-stack
        direction="block"
        gap="base"
      >
        <s-banner
          heading="تقسيط 6 شهور"
          tone="info"
        >
          <s-text>
            تم اختيار طريقة الدفع:
            تقسيط 6 شهور تربل زيرو.
          </s-text>
        </s-banner>

        <s-button
          variant="critical"
          onClick={
            startSixMonthsPayment
          }
          loading={
            isSubmittingInstallment
          }
          disabled={
            isSubmittingInstallment
          }
        >
          {isSubmittingInstallment
            ? 'جاري تجهيز الدفع...'
            : 'تأكيد التقسيط 6 شهور'}
        </s-button>

        {installmentError && (
          <s-banner
            heading="حدث خطأ"
            tone="critical"
          >
            <s-text>
              {installmentError}
            </s-text>
          </s-banner>
        )}
      </s-stack>
    );
  }

  // ============================================================
  // DEFAULT
  // ============================================================

  return null;
  }

// ============================================================
// MAIN CHECKOUT EXTENSION
// ============================================================

function Extension() {
  return <PaymentExtension />;
}

