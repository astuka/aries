import {
  createContext,
  useContext,
  useState,
  ReactNode,
  useEffect,
  useCallback,
} from 'react';
import type { InboxItem, SkillNodeType } from '@/lib/types';
import { getDb, subscribeToChanges } from '@/lib/database';

interface InboxContextType {
  items: InboxItem[];
  addItem: (name: string, url?: string | null, nodeCategory?: SkillNodeType | null) => void;
  updateItem: (id: string, updates: Partial<InboxItem>) => void;
  deleteItem: (id: string) => void;
  isLoading: boolean;
}

const InboxContext = createContext<InboxContextType | undefined>(undefined);

function dbRowToInboxItem(row: Record<string, unknown>): InboxItem {
  return {
    id: String(row.id),
    name: String(row.name),
    url: row.url as string | null ?? null,
    nodeCategory: row.node_category as SkillNodeType | null ?? null,
    createdAt: String(row.created_at),
    userProfileId: '1',
  };
}

export function InboxProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<InboxItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function loadInbox() {
      const db = getDb();
      try {
        const rows = await db.getAll('inbox');
        const inboxItems = rows.map(dbRowToInboxItem);
        inboxItems.sort((a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
        setItems(inboxItems);
      } catch (error) {
        console.error('Failed to load inbox:', error);
      } finally {
        setIsLoading(false);
      }
    }
    loadInbox();
  }, []);

  // Live sync: reload when rows change elsewhere (agents, CLI, other devices).
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = subscribeToChanges('inbox', () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(async () => {
        try {
          const rows = await getDb().getAll('inbox');
          setItems(rows.map(dbRowToInboxItem).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
        } catch (error) {
          console.error('Failed to refresh inbox:', error);
        }
      }, 400);
    });
    return () => { if (timer) clearTimeout(timer); unsubscribe(); };
  }, []);

  const addItem = useCallback(
    (name: string, url?: string | null, nodeCategory?: SkillNodeType | null) => {
      const db = getDb();
      const id = crypto.randomUUID();
      const createdAt = new Date().toISOString();

      const newItem: InboxItem = {
        id,
        name,
        url: url || null,
        nodeCategory: nodeCategory || null,
        createdAt,
        userProfileId: '1',
      };

      db.insert('inbox', {
        id,
        name,
        url: url || null,
        node_category: nodeCategory || null,
        created_at: createdAt,
      });
      setItems(prev => [newItem, ...prev]);
    },
    []
  );

  const updateItem = useCallback((id: string, updates: Partial<InboxItem>) => {
    const db = getDb();
    const dbUpdates: Record<string, unknown> = {};
    if ('name' in updates) dbUpdates.name = updates.name;
    if ('url' in updates) dbUpdates.url = updates.url;
    if ('nodeCategory' in updates) dbUpdates.node_category = updates.nodeCategory;
    db.update('inbox', id, dbUpdates);
    setItems(prev => prev.map(item => (item.id === id ? { ...item, ...updates } : item)));
  }, []);

  const deleteItem = useCallback((id: string) => {
    const db = getDb();
    db.remove('inbox', id);
    setItems(prev => prev.filter(item => item.id !== id));
  }, []);

  return (
    <InboxContext.Provider value={{ items, addItem, updateItem, deleteItem, isLoading }}>
      {children}
    </InboxContext.Provider>
  );
}

export function useInbox() {
  const context = useContext(InboxContext);
  if (context === undefined) {
    throw new Error('useInbox must be used within an InboxProvider');
  }
  return context;
}
