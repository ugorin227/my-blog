import Image from "next/image";
import Link from "next/link";
import type { Blog } from "@/types/blog";

const CAPTIONS: Record<string, string> = {
  "bvyisr-j1xk": "寝床の広さを実測。段差対策とシートの倒し方をまとめました。",
  "axgvtuy46gf": "RVパークいまづでの初車中泊。寝心地と使った装備の記録です。",
};

type CarCampEntryProps = {
  blogs: Blog[];
};

export function CarCampEntry({ blogs }: CarCampEntryProps) {
  if (blogs.length === 0) {
    return null;
  }

  return (
    <section className="mb-12 rounded-xl border border-zinc-200 p-6 dark:border-zinc-800">
      <h2 className="text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
        ハスラーで車中泊するなら
      </h2>
      <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
        まず寝床の作り方を押さえて、実際の1泊の様子をどうぞ。
      </p>
      <div className="mt-4 space-y-4">
        {blogs.map((blog) => (
          <Link
            key={blog.id}
            href={`/blog/${blog.id}`}
            className="group flex items-center gap-4"
          >
            {blog.eyecatch && (
              <div className="relative aspect-[16/9] w-32 shrink-0 overflow-hidden rounded-lg bg-zinc-100 dark:bg-zinc-900 sm:w-40">
                <Image
                  src={blog.eyecatch.url}
                  alt={blog.title}
                  fill
                  className="object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                  sizes="160px"
                />
              </div>
            )}
            <div className="min-w-0">
              <p className="font-semibold leading-snug text-zinc-900 transition-colors group-hover:text-blue-600 dark:text-zinc-50 dark:group-hover:text-blue-400">
                {blog.title}
              </p>
              {CAPTIONS[blog.id] && (
                <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                  {CAPTIONS[blog.id]}
                </p>
              )}
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
