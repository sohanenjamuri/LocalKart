import { useRef, useState } from "react";
import { image } from "./Editors";
import {
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  X,
  LocateFixed,
} from "lucide-react";
import "./customerTools.css";
export function Coordinates() {
  const [note, set] = useState("");
  return (
    <div>
      <button
        type="button"
        onClick={(e) => {
          const form = e.currentTarget.form!;
          if (!navigator.geolocation) {
            set("Enter coordinates manually.");
            return;
          }
          set("Locating…");
          navigator.geolocation.getCurrentPosition(
            ({ coords }) => {
              if (!form.isConnected) return;
              for (const field of ["latitude", "longitude"] as const) {
                const input = form.elements.namedItem(
                  field,
                ) as HTMLInputElement;
                input.value = String(coords[field]);
              }
              set(
                "Coordinates filled. Check your street and PIN before saving.",
              );
            },
            () => set("Location unavailable. Enter coordinates manually."),
            { timeout: 10000, enableHighAccuracy: true },
          );
        }}
      >
        <LocateFixed size={16} /> Use my location
      </button>
      <small aria-live="polite">{note}</small>
    </div>
  );
}
export function Gallery({
  photos,
  title,
}: {
  photos: string[];
  title: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    stage = useRef<HTMLDivElement>(null);
  const [index, select] = useState(0),
    [zoom, scale] = useState(1);
  function resize(n: number) {
    scale(n);
    requestAnimationFrame(() => {
      const el = stage.current;
      if (el)
        el.scrollTo(
          (el.scrollWidth - el.clientWidth) / 2,
          (el.scrollHeight - el.clientHeight) / 2,
        );
    });
  }
  function move(n: number) {
    select((n + photos.length) % photos.length);
    resize(1);
  }
  return (
    <div className="gallery">
      <button
        className="pic previewPhoto"
        aria-label="Zoom product image"
        onClick={() => {
          dialog.current?.showModal();
          resize(1.5);
        }}
      >
        <img src={image(photos[index])} alt={title} />
        <span>
          <ZoomIn size={18} /> Zoom
        </span>
      </button>
      {photos.length > 1 && (
        <div className="tools">
          {photos.map((id, n) => (
            <button key={n} aria-pressed={n === index} onClick={() => move(n)}>
              <img width="58" src={image(id)} alt={"Photo " + (n + 1)} />
            </button>
          ))}
        </div>
      )}
      <dialog
        ref={dialog}
        className="photoViewer"
        aria-label={title + " gallery"}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") move(index - 1);
          if (e.key === "ArrowRight") move(index + 1);
        }}
      >
        <div className="between">
          <strong>{title}</strong>
          <button
            aria-label="Close gallery"
            onClick={() => dialog.current?.close()}
          >
            <X />
          </button>
        </div>
        <div ref={stage} className="photoStage">
          <img
            src={image(photos[index])}
            alt={title}
            style={{ width: zoom * 100 + "%", height: zoom * 100 + "%" }}
            onDoubleClick={() => resize(zoom === 1 ? 2 : 1)}
          />
        </div>
        <div className="tools">
          {photos.length > 1 && (
            <>
              <button
                aria-label="Previous photo"
                onClick={() => move(index - 1)}
              >
                <ChevronLeft />
              </button>
              <span aria-live="polite">
                {index + 1} / {photos.length}
              </span>
              <button aria-label="Next photo" onClick={() => move(index + 1)}>
                <ChevronRight />
              </button>
            </>
          )}
          <button
            aria-label="Zoom out"
            disabled={zoom <= 1}
            onClick={() => resize(zoom - 0.5)}
          >
            <ZoomOut />
          </button>
          <button aria-label="Reset zoom" onClick={() => resize(1)}>
            {zoom * 100}%
          </button>
          <button
            aria-label="Zoom in"
            disabled={zoom >= 3}
            onClick={() => resize(zoom + 0.5)}
          >
            <ZoomIn />
          </button>
        </div>
      </dialog>
    </div>
  );
}
