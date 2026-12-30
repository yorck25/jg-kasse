import { Suspense } from "react";
import Kasse from "./kasse";

export default function Page() {
  return (
    <Suspense fallback={<main>Kasse wird geladen …</main>}>
      <Kasse />
    </Suspense>
  );
}
