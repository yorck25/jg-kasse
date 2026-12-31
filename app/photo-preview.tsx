"use client";
import { useState } from "react";
import Image from "next/image";
import * as Dialog from "@radix-ui/react-dialog";
import { Download, ImageIcon, X } from "lucide-react";

export default function PhotoPreview({
  title,
  url,
}: {
  title: string;
  url: string;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <Dialog.Root onOpenChange={() => setFailed(false)}>
      <Dialog.Trigger className="plain">
        <ImageIcon />
        Foto ansehen
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="dialog pdf" aria-describedby={undefined}>
          <Dialog.Title>{title}</Dialog.Title>
          <Dialog.Close className="plain close" aria-label="Schließen">
            <X />
          </Dialog.Close>
          <div className="pdf-tools">
            <a href={url} download>
              <Download />
              Herunterladen
            </a>
          </div>
          <div className="photo-view">
            {failed ? (
              <p>
                Dieses Bild kann hier nicht angezeigt werden. Bitte lade es
                herunter.
              </p>
            ) : (
              <Image
                unoptimized
                fill
                src={url}
                alt={title}
                onError={() => setFailed(true)}
              />
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
