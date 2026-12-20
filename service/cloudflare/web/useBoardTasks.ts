import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "./api";
import {
  createBoardTask,
  deleteBoardTask,
  dispatchBoardTask,
  fetchBoardTaskDetail,
  fetchBoardTasks,
  followupBoardTask,
  patchBoardTask,
  type BoardTask,
  type BoardTaskStatus,
  type CreateBoardTaskPayload,
} from "./board-tasks-api";

export interface BoardTasksController {
  tasks: BoardTask[];
  loading: boolean;
  error: string;
  selectedTask: BoardTask | null;
  detailLoading: boolean;
  refresh: (syncReplies?: boolean) => void;
  openTask: (idOrCode: string) => Promise<void>;
  closeTask: () => void;
  createTask: (payload: CreateBoardTaskPayload, idempotencyKey: string) => Promise<BoardTask>;
  moveTask: (taskId: string, status: BoardTaskStatus) => Promise<void>;
  dispatchTask: (taskId: string) => Promise<void>;
  sendFollowup: (taskId: string, text: string) => Promise<void>;
  removeTask: (taskId: string) => Promise<void>;
}

export function useBoardTasks({
  userId,
  active,
  onOutgoingChanged,
}: {
  userId: string | undefined;
  active: boolean;
  onOutgoingChanged: () => void;
}): BoardTasksController {
  const [tasks, setTasks] = useState<BoardTask[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [selectedTask, setSelectedTask] = useState<BoardTask | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [rev, setRev] = useState(0);
  const syncNextRef = useRef(false);
  const prevStateRef = useRef<{ userId: string | undefined; rev: number; active: boolean }>({
    userId: undefined,
    rev: -1,
    active: false,
  });
  const tasksRef = useRef<BoardTask[]>([]);
  tasksRef.current = tasks;

  const refresh = useCallback((syncReplies = true) => {
    syncNextRef.current = syncReplies;
    setRev(v => v + 1);
  }, []);

  useEffect(() => {
    if (!userId) {
      prevStateRef.current = { userId: undefined, rev, active: false };
      setTasks([]);
      setSelectedTask(null);
      setError("");
      return;
    }
    const prev = prevStateRef.current;
    const userChanged = prev.userId !== userId;
    const revChanged = prev.rev !== rev;
    const enteredActive = active && !prev.active;
    prevStateRef.current = { userId, rev, active };
    if (!userChanged && !revChanged && !enteredActive) return;

    const shouldSync = active || syncNextRef.current;
    syncNextRef.current = false;
    let mounted = true;
    setLoading(true);
    setError("");
    fetchBoardTasks({ syncReplies: shouldSync })
      .then(items => {
        if (!mounted) return;
        setTasks(items);
        setSelectedTask(prevTask => {
          if (!prevTask) return null;
          const updated = items.find(x => x.id === prevTask.id);
          return updated ? { ...updated, events: prevTask.events } : null;
        });
      })
      .catch(failure => { if (mounted) setError(errorMessage(failure)); })
      .finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [userId, active, rev]);

  const openTask = useCallback(async (idOrCode: string) => {
    setDetailLoading(true);
    setError("");
    try {
      const detail = await fetchBoardTaskDetail(idOrCode);
      setSelectedTask(detail);
      setTasks(prev => (prev.some(t => t.id === detail.id) ? prev.map(t => (t.id === detail.id ? detail : t)) : [detail, ...prev]));
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const closeTask = useCallback(() => setSelectedTask(null), []);

  const createTask = useCallback(async (payload: CreateBoardTaskPayload, idempotencyKey: string) => {
    const created = await createBoardTask(payload, idempotencyKey);
    setTasks(prev => [created, ...prev.filter(t => t.id !== created.id)]);
    if (payload.dispatchMode === "now") onOutgoingChanged();
    return created;
  }, [onOutgoingChanged]);

  const moveTask = useCallback(async (taskId: string, status: BoardTaskStatus) => {
    const previous = tasksRef.current;
    setTasks(prev => prev.map(t => (t.id === taskId ? { ...t, status } : t)));
    setSelectedTask(prev => (prev && prev.id === taskId ? { ...prev, status } : prev));
    try {
      const updated = await patchBoardTask(taskId, { status });
      setTasks(prev => prev.map(t => (t.id === updated.id ? updated : t)));
      setSelectedTask(prev => (prev && prev.id === updated.id ? updated : prev));
    } catch (failure) {
      setTasks(previous);
      setError(errorMessage(failure));
    }
  }, []);

  const dispatchTask = useCallback(async (taskId: string) => {
    setError("");
    try {
      const updated = await dispatchBoardTask(taskId, `bt_${crypto.randomUUID().replace(/-/g, "")}`);
      setTasks(prev => prev.map(t => (t.id === updated.id ? updated : t)));
      setSelectedTask(prev => (prev && prev.id === updated.id ? updated : prev));
      onOutgoingChanged();
    } catch (failure) {
      setError(errorMessage(failure));
    }
  }, [onOutgoingChanged]);

  const sendFollowup = useCallback(async (taskId: string, text: string) => {
    const updated = await followupBoardTask(taskId, text, `bt_${crypto.randomUUID().replace(/-/g, "")}`);
    setTasks(prev => prev.map(t => (t.id === updated.id ? updated : t)));
    setSelectedTask(updated);
    onOutgoingChanged();
  }, [onOutgoingChanged]);

  const removeTask = useCallback(async (taskId: string) => {
    await deleteBoardTask(taskId);
    setTasks(prev => prev.filter(t => t.id !== taskId));
    setSelectedTask(prev => (prev?.id === taskId ? null : prev));
  }, []);

  return {
    tasks,
    loading,
    error,
    selectedTask,
    detailLoading,
    refresh,
    openTask,
    closeTask,
    createTask,
    moveTask,
    dispatchTask,
    sendFollowup,
    removeTask,
  };
}
