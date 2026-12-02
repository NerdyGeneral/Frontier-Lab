'use client';

import { createContext, Fragment, useContext, useId, useState } from 'react';
import type { ComponentPropsWithoutRef, ReactNode } from 'react';

const ProductControlSectionsContext = createContext(false);

/** Hosted product workspaces already select one task at a time. Their controls
 * stay visible; other workbenches keep the existing disclosure presentation. */
export const ProductControlSectionsProvider = ProductControlSectionsContext.Provider;
export function useProductControlSections() { return useContext(ProductControlSectionsContext); }

type ProductControlSectionProps = Pick<ComponentPropsWithoutRef<'details'>, 'id' | 'className' | 'open' | 'onToggle'> & {
  title: ReactNode;
  children: ReactNode;
};

export function ProductControlSection({ title, children, id, className, open, onToggle }: ProductControlSectionProps) {
  const flat = useProductControlSections();
  const headingId = useId();
  if (!flat) return <details id={id} className={className} open={open} onToggle={onToggle}><summary>{title}</summary>{children}</details>;
  return <section id={id} className={['product-control-section', className].filter(Boolean).join(' ')} aria-labelledby={headingId}>
    <h4 id={headingId} className="product-control-heading">{title}</h4>
    {children}
  </section>;
}

/** A selected record bounds repeated reports without discarding their mounted
 * state. Classic and other workbenches retain the complete original list. */
export function ProductControlHistory({ label, records }: {
  label: string;
  records: Array<{ id: string; label: string; content: ReactNode }>;
}) {
  const flat = useProductControlSections();
  const id = useId();
  const [selectedId, setSelectedId] = useState('');
  const selected = records.find(record => record.id === selectedId) ?? records[0];
  if (!flat) return <>{records.map(record => <Fragment key={record.id}>{record.content}</Fragment>)}</>;
  return <div className="product-control-history">
    {records.length > 1 && <label className="line-control wide-select" htmlFor={id}>{label}<select id={id} value={selected?.id ?? ''} onChange={event => setSelectedId(event.target.value)}>
      {records.map(record => <option key={record.id} value={record.id}>{record.label}</option>)}
    </select></label>}
    {records.map(record => <div key={record.id} hidden={record.id !== selected?.id}>{record.content}</div>)}
  </div>;
}
