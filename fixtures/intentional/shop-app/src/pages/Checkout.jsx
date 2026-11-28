import { useEffect, useRef } from "react";
import { loadPaymentWidget } from "@tosspayments/payment-widget-sdk";
import RefundNotice from "../components/RefundNotice";

export default function Checkout() {
  const widgetRef = useRef(null);

  useEffect(() => {
    loadPaymentWidget(import.meta.env.VITE_TOSS_CLIENT_KEY, "ANONYMOUS").then((widget) => {
      widget.renderPaymentMethods("#payment", { value: 120000 });
      widgetRef.current = widget;
    });
  }, []);

  return (
    <form onSubmit={(e) => e.preventDefault()}>
      <h1>주문하기</h1>
      <label htmlFor="name">받는 분 이름</label>
      <input id="name" name="name" type="text" required />

      <label htmlFor="phone">휴대폰 번호</label>
      <input id="phone" name="phone" type="tel" required />

      <label htmlFor="address">배송 주소</label>
      <input id="address" name="address" type="text" required />

      <label>
        <input type="checkbox" name="agree_privacy" required />
        [필수] 개인정보 수집·이용 동의
      </label>

      <div id="payment" />
      <RefundNotice />
      <button type="submit">결제하기</button>
    </form>
  );
}
