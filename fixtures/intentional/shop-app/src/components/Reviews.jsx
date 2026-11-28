const REVIEWS = [
  { name: "김민지", rating: 5, text: "정품이 확실하고 배송도 빨라요" },
  { name: "이서준", rating: 5, text: "검수 사진이 꼼꼼해서 믿음이 가요" },
  { name: "박하은", rating: 4, text: "가격이 합리적이에요" },
];

export default function Reviews() {
  return (
    <section>
      <h2>구매 후기</h2>
      {REVIEWS.map((r) => (
        <article key={r.name}>
          <strong>{r.name}</strong> <span>{"★".repeat(r.rating)}</span>
          <p>{r.text}</p>
        </article>
      ))}
    </section>
  );
}
