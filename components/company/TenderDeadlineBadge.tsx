import {deadlineInfo} from "../../lib/tenders/offer-review";
import styles from "./TenderLoop.module.css";
export default function TenderDeadlineBadge({date,now,status,small=false}:{date:string|null|undefined;now?:number;status?:string;small?:boolean}){
 const due=deadlineInfo(date,now,status),Tag=small?"small":"span";
 return <Tag className={styles.deadline} data-state={due.state} data-priority={due.priority}>{due.label}</Tag>;
}
