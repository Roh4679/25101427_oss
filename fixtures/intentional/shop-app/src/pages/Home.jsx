import { Link } from "react-router-dom";
import Reviews from "../components/Reviews";

export default function Home() {
  return (
    <main>
      <h1>업계 1위 명품 중고 거래</h1>
      <img src="/hero.jpg" alt="정품 검수를 마친 가방 사진" />
      <p>전문가가 검수한 정품만 판매합니다.</p>
      <Link to="/checkout">지금 구매하기</Link>
      <Reviews />
      <footer>
        <Link to="/privacy">개인정보처리방침</Link>
        <p>상호: 리셀마켓 | 대표자: 홍길동 | 사업자등록번호: 123-45-67890</p>
      </footer>
    </main>
  );
}
