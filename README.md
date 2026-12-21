# Nabora 
Searches an image folder recursively for Pandora now playing screenshots and extracts the song and artist name. It downloads the video as MP3. Then adds the song meta, MP3 path, and source screenshot path to a CSV. Optionally it will remove the corresponding source screenshot.

In my test environment I will run this periodically to scan my Immich photo service for any Pandora screenshots. I will have it optionally remove the screenshots in my use case as I only save them for this exact purpose... albeit manually. Thus, I never actually get around to going through the screenshots and looking up the song I liked. This way, it happens automatically.

Next step is to have it stream this folder to an Internet Shout/Icecast or similar server, which in turn I will write a native mobile phone app to use for listening. Thus completing the loop.

## Example
| Relative Path | Song Title | Artist Name | YouTube Link |
| :--- | :--- | :--- | :--- |
| Screenshot_20261220-102746_Pandora.png | Ocean (Bonus Track) (feat. Eden Nash) | Ren | https://youtube.com/watch?v=xoi7pI0zGPA |
| Screenshot_20261220-182547_Pandora.png | Brain Stew | Little Stranger & Pepper | https://youtube.com/watch?v=Cg3t_5sYpWo |


