import React, { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';

interface BookCoverImageProps {
  src: string;
  alt: string;
  title: string;
  className?: string;
  filterStyle?: string;
  imgStyle?: React.CSSProperties;
}

export const BookCoverImage: React.FC<BookCoverImageProps> = ({
  src,
  alt,
  title,
  className = '',
  filterStyle,
  imgStyle,
}) => {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [src]);

  if (hasError || !src) {
    return (
      <div
        className={`flex flex-col items-center justify-center p-4 text-center bg-gradient-to-br from-[#EAE8E0] to-[#D6D3C7] dark:from-[#1D1F23] dark:to-[#131417] text-[#181816] dark:text-[#D8D4CA] ${className}`}
      >
        <BookOpen className="w-8 h-8 mb-2 opacity-60" strokeWidth={1.5} />
        <span className="text-xs font-medium line-clamp-3 leading-snug">{title}</span>
      </div>
    );
  }

  const mergedStyle: React.CSSProperties | undefined =
    filterStyle || imgStyle
      ? { ...(filterStyle ? { filter: filterStyle } : {}), ...imgStyle }
      : undefined;

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setHasError(true)}
      style={mergedStyle}
      className={className}
    />
  );
};
