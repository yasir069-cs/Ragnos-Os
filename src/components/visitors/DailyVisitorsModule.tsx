import { OperationsDeskPanel } from '../operations/OperationsDeskPanel';
import { useOperationsDesk } from '../operations/useOperationsDesk';

export function DailyVisitorsModule() {
  const controller = useOperationsDesk('visitors');
  return <OperationsDeskPanel deskKey="visitors" controller={controller} />;
}
