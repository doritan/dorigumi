export function StateBlock({ title, detail }: { title: string; detail?: string }) {
  return (
    <section className="state-block">
      <h1>{title}</h1>
      {detail ? <p>{detail}</p> : null}
    </section>
  );
}
