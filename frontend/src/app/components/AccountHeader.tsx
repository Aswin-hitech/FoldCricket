import { Link } from 'react-router-dom'
import { ThemeToggle } from '../../context/ThemeContext'
import { AccountMenu } from './AccountMenu'
import { ArrowLeftIcon } from './Icons'
import styles from './AccountHeader.module.css'

export function AccountHeader() {
  return (
    <header className={styles.bar}>
      <div className={styles.inner}>
        <Link to="/" className={styles.brand}>
          <img src="/logo.jpg" alt="" className={styles.logo} />
          <span className={styles.brandName}>FoldCricket</span>
        </Link>
        <div className={styles.actions}>
          <Link to="/" className={styles.playLink}>
            <ArrowLeftIcon size={14} />
            <span>Play</span>
          </Link>
          <ThemeToggle />
          <AccountMenu />
        </div>
      </div>
    </header>
  )
}
