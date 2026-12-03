// 위쪽 바의 로고 (DːON 글자 로고 그림, public/logo/don-logo.png). 첫 화면과 다른 화면이 같은 모양을 쓴다.
// 탭 아이콘은 app/icon.png(같은 로고). 그림 원본: 디자인2 "로고.png" (12/3), 글자색 #0B57D0.
import Image from "next/image";
import Link from "next/link";

export function SiteLogo() {
  return (
    <Link href="/" className="flex items-center" aria-label="DːON 첫 화면">
      <Image src="/logo/don-logo.png" alt="DːON" width={515} height={160} priority className="h-7 w-auto" />
    </Link>
  );
}
