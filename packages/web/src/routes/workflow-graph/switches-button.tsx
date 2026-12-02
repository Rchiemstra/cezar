import { useMutation, useQueryClient } from '@tanstack/react-query'
import { SlidersHorizontalIcon } from 'lucide-react'
import { useId } from 'react'
import type { WorkflowSwitchesResponse } from '@open-mercato/cezar-api-client'

import { setWorkflowSwitch } from '@/api/client'
import { queryKeys, useWorkflowSwitches } from '@/api/queries'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { toast } from '@/components/ui/toaster'
import { cn } from '@/lib/utils'

type WorkflowSwitch = WorkflowSwitchesResponse['switches'][number]

/**
 * The project's workflow switches (`.ai/cezar/switches.json`), one click away from the workflow and
 * from a running task's graph. The project's scripts read them at their next choice, so a flip also
 * reaches tasks that are halfway. A project without switches shows no button.
 */
export function SwitchesButton({ className }: { className?: string }) {
  const { data } = useWorkflowSwitches()
  if (!data || (!data.switches.length && !data.problem)) return null
  // A pause that nobody remembers looks like a stuck task, so it shows without opening the panel.
  const alerts = data.switches.filter((s) => s.alert && s.on)
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          size="sm"
          variant="ghost"
          data-slot="workflow-switches"
          className={cn((alerts.length || data.problem) && 'text-warning', className)}
        >
          <SlidersHorizontalIcon /> Switches
          {alerts.length ? <span>· {alerts.map((s) => s.label).join(', ')}</span> : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="max-h-[min(36rem,80vh)] w-88 max-w-[calc(100vw-1rem)] overflow-y-auto">
        <p className="text-ui font-medium">Switches</p>
        <p className="mt-0.5 text-label text-muted-foreground">
          For all tasks, also the ones that are halfway. An agent that is already working finishes first.
        </p>
        {data.problem ? (
          <p role="alert" className="mt-3 text-label text-danger">
            {data.problem}. Fix the file to use the switches here.
          </p>
        ) : null}
        {groupsOf(data.switches).map(([group, switches]) => (
          <section key={group} className="mt-3" aria-label={group || 'Switches'}>
            {group ? <h3 className="text-label text-muted-foreground">{group}</h3> : null}
            {switches.map((s) => (
              <SwitchRow key={s.key} value={s} />
            ))}
          </section>
        ))}
      </PopoverContent>
    </Popover>
  )
}

function SwitchRow({ value }: { value: WorkflowSwitch }) {
  const id = useId()
  const queryClient = useQueryClient()
  const flip = useMutation({
    // The key belongs to the project on screen at the click, not to the one open when it settles.
    mutationFn: async (on: boolean) => {
      const queryKey = queryKeys.workflowSwitches
      const next = await setWorkflowSwitch(value.key, on)
      await queryClient.cancelQueries({ queryKey })
      queryClient.setQueryData(queryKey, next)
      void queryClient.invalidateQueries({ queryKey })
    },
    onError: (err) => toast(`Could not change “${value.label}”: ${err.message}`, { tone: 'danger' }),
  })
  return (
    <div className="flex items-start gap-3 py-1.5">
      <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
        <span className="block text-ui">{value.label}</span>
        {value.help ? (
          <span id={`${id}-help`} className="block text-label text-muted-foreground">
            {value.help}
          </span>
        ) : null}
      </label>
      <Switch
        id={id}
        aria-label={value.label}
        aria-describedby={value.help ? `${id}-help` : undefined}
        className="mt-0.5"
        checked={flip.isPending ? flip.variables : value.on}
        disabled={flip.isPending}
        onCheckedChange={(on) => flip.mutate(on)}
      />
    </div>
  )
}

/** Groups in the order they first appear. */
function groupsOf(switches: WorkflowSwitch[]): [string, WorkflowSwitch[]][] {
  const groups = new Map<string, WorkflowSwitch[]>()
  for (const s of switches) groups.set(s.group ?? '', [...(groups.get(s.group ?? '') ?? []), s])
  return [...groups]
}
