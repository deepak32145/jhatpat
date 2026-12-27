interface Props {
  item: { name: string; emoji: string; imageUrl: string | null };
  className?: string;
}

export function ProductPicture({ item, className = '' }: Props) {
  return (
    <span aria-hidden className={`grid shrink-0 place-items-center overflow-hidden rounded-xl bg-ground ${className}`}>
      {item.imageUrl ? <img src={item.imageUrl} alt="" loading="lazy" className="size-full object-contain" /> : item.emoji}
    </span>
  );
}
