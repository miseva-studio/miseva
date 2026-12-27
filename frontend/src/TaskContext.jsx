import React, { createContext, useContext, useEffect } from 'react'

/* 全局任务唯一数据源：App 统一轮询/SSE 刷新 tasks，通过 Context 下发；
   各页面/组件订阅过滤，不再各自起定时器拉 /api/tasks。 */
const TaskCtx = createContext([])

let _published = []
const _subs = new Set()

export function getPublishedTasks() { return _published }

export function publishTasks(list) {
  _published = Array.isArray(list) ? list : []
  _subs.forEach(fn => { try { fn(_published) } catch (e) {} })
}

export function TaskProvider({ tasks, children }) {
  const list = Array.isArray(tasks) ? tasks : []
  useEffect(() => { publishTasks(list) }, [list])
  return <TaskCtx.Provider value={list}>{children}</TaskCtx.Provider>
}

export function useGlobalTasks() {
  return useContext(TaskCtx)
}
