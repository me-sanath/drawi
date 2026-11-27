import { useValue } from 'tldraw'
import { inkDebugEnabled, lastInkStats } from './inkDebug'

export function InkDebugHud() {
	const enabled = useValue(inkDebugEnabled)
	const stats = useValue(lastInkStats)
	if (!enabled) return null
	return (
		<div className="drawi-ink-debug">
			{stats ? (
				<>
					<div>
						events {stats.events} · samples {stats.samples}
					</div>
					<div>
						out of order {stats.outOfOrder} · repeats {stats.duplicates}
					</div>
					<div>
						backtracks {stats.backtracks} · zero pressure {stats.zeroPressure}
					</div>
					<div>{stats.rebuilt ? 'rebuilt in time order' : 'used as delivered'}</div>
				</>
			) : (
				'Ink debug on: draw a stroke'
			)}
		</div>
	)
}
