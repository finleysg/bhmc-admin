/** Money that looks wrong: stop and check before going on. Loud in both themes. */
export function MoneyWarnings({ warnings }: { warnings: string[] }) {
	return warnings.map((warning) => (
		<div key={warning} role="alert" className="rounded-md bg-red-700 p-4 text-white">
			<p className="text-lg font-bold">Stop: the skins money doesn&apos;t add up</p>
			<p>{warning}</p>
		</div>
	))
}
