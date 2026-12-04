/** The event's library folder, under Events / <season>: "12-10 Individual LG-LN". */
export function eventFolderName(startDate: string, name: string): string {
	const monthDay = startDate.slice(5, 10)
	// Folder names can't contain slashes ("LG/LN").
	return `${monthDay} ${name.replace(/[\\/]/g, "-")}`.slice(0, 200)
}
