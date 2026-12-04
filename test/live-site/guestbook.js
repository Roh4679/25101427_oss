// 정적 분석 전용 (서버가 내보내지 않음). 사용자 게시물 신호(user_content)를 만들어
// ux/terms-page가 적용되게 한다 → live.test.ts의 설정 페이지 테스트(T48~T50b)가 이 의무로 확인한다.
export async function addEntry(db, collection, addDoc, entry) {
  await addDoc(collection(db, "guestbook"), entry);
}
