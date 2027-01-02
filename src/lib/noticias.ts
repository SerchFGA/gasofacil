// Las notas en su orden: de la más nueva a la más vieja y, en el mismo día, por `orden`.
interface Nota {
  id: string;
  data: { publicada: string; orden: number };
}
export const ordenarNoticias = <T extends Nota>(notas: T[]): T[] =>
  notas.toSorted(
    (a, b) => b.data.publicada.localeCompare(a.data.publicada) || a.data.orden - b.data.orden,
  );
