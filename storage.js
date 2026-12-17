// The large data lives in IndexedDB, it is read into memory before the other scripts start, so they can keep reading it directly
let appStorage = (() => {
	let databaseName = `relationIndexData`
	let storeName = `values`
	let keys = [`persons`, `activeHistory`, `placeCoordinates`]
	let values = new Map()
	let database = null
	let hasWarned = false

	let openDatabase = () => new Promise((resolve, reject) => {
		let request = indexedDB.open(databaseName, 1)

		request.onupgradeneeded = () => request.result.createObjectStore(storeName)
		request.onsuccess = () => resolve(request.result)
		request.onerror = () => reject(request.error)
	})

	let runRequest = (mode, action) => new Promise((resolve, reject) => {
		let transaction = database.transaction(storeName, mode)
		let request = action(transaction.objectStore(storeName))

		transaction.oncomplete = () => resolve(request.result)
		transaction.onabort = () => reject(transaction.error)
	})

	// A failed save must be seen, otherwise work would be lost without anyone knowing
	let warnSaveFailed = () => {
		if(!hasWarned){
			hasWarned = true

			alert(`Saving failed, export your data now before closing this page.`)
		}
	}

	let set = (key, value) => {
		values.set(key, value)

		return runRequest(`readwrite`, (store) => store.put(value, key)).catch(warnSaveFailed)
	}

	let get = (key) => values.get(key)

	// Data still in localStorage is copied over once, and only removed from there after the copy has been written
	let load = async () => {
		database = await openDatabase()

		for(let key of keys){
			let value = await runRequest(`readonly`, (store) => store.get(key))

			if(value === undefined){
				let text = localStorage.getItem(key)

				if(text === null){
					continue
				}

				value = JSON.parse(text)

				await runRequest(`readwrite`, (store) => store.put(value, key))
			}

			localStorage.removeItem(key)
			values.set(key, value)
		}

		// Asks the browser not to clear this data when the disk runs low
		globalThis.navigator?.storage?.persist?.()
	}

	return {
		load : load,
		get : get,
		set : set
	}
})()

// The app scripts are added one at a time, in the order they depend on each other
let loadSiteScripts = async () => {
	try {
		await appStorage.load()
	} catch(error) {
		console.error(error)
		alert(`The saved data could not be read, so the app has not been started. Nothing has been changed.`)

		return
	}

	let sources = [`scripts.js`, `timeline.js`, `https://unpkg.com/leaflet@1.9.4/dist/leaflet.js`, `places.js`, `relations.js`, `namepaste.js`, `researchqueue.js`]

	for(let source of sources){
		await new Promise((resolve) => {
			let script = document.createElement(`script`)

			script.src = source
			script.onload = resolve
			script.onerror = resolve

			document.body.append(script)
		})
	}
}

loadSiteScripts()
