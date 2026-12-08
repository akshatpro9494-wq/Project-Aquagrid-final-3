import { motion } from 'motion/react';

interface PagePlaceholderProps {
  title: string;
  description: string;
  badge?: string;
}

export function PagePlaceholder({ title, description, badge }: PagePlaceholderProps) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="rounded-[var(--radius-lg)] border border-hairline bg-surface p-6 sm:p-8"
    >
      {badge && (
        <span className="mb-3 inline-block rounded-[var(--radius-pill)] border border-hairline bg-bg px-3 py-1 text-xs font-medium text-text-secondary">
          {badge}
        </span>
      )}
      <h1 className="text-2xl font-semibold tracking-tight text-text">{title}</h1>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-text-secondary">
        {description}
      </p>
    </motion.section>
  );
}
