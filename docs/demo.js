function photo(file, source) {
  return {
    file: "./assets/archive/" + file + ".webp",
    source: "https://commons.wikimedia.org/wiki/File:" + encodeURIComponent(source.replaceAll(" ", "_"))
  };
}

export const demos = [
  {
    id: "demo-fuel", car: "1976 Porsche 911 S", location: "East Brisbane, AU", handle: "archive",
    tapeTime: "FEB 29 2016 · 09:31", author: "John Robert McPherson",
    license: "CC0 1.0", licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
    photos: [photo("fuel", "Porsche 911 Coupe 1976 BP Service Station Lytton Rd East Brisbane P1430100.jpg")]
  },
  {
    id: "demo-m3", car: "BMW M3 (E30)", location: "Location unlisted", handle: "archive",
    tapeTime: "MAY 14 2009", author: "Rudolf Stricker", letterbox: true, license: "Attribution required",
    photos: [photo("bmw-front", "BMW M3 E30 front 20090514.jpg"), photo("bmw-rear", "BMW M3 E30 rear 20090514.jpg")]
  },
  {
    id: "demo-supra", car: "Toyota Supra Mk IV", location: "Roadside spot", handle: "archive",
    tapeTime: "OCT 27 2007 · 11:11", author: "Nam Nguyen",
    license: "CC BY 2.0", licenseUrl: "https://creativecommons.org/licenses/by/2.0/",
    photos: [photo("supra", "Red Toyota Supra.jpg")]
  },
  {
    id: "demo-promenade", car: "1975 Porsche 911 S", location: "Llandudno, Wales", handle: "archive",
    tapeTime: "MAY 21 2017 · 09:22", author: "Andrew Bone", letterbox: true,
    license: "CC BY 2.0", licenseUrl: "https://creativecommons.org/licenses/by/2.0/",
    photos: [photo("prom-front", "Porsche 911S (1975) (34799472746).jpg"), photo("prom-rear", "Porsche 911S (1975) (33996179774).jpg")]
  },
  {
    id: "demo-rx7", car: "Mazda RX-7 (FD)", location: "Sydney, AU", handle: "archive",
    tapeTime: "OCT 09 2012 · 13:11", author: "FotoSleuth", letterbox: true,
    license: "CC BY 2.0", licenseUrl: "https://creativecommons.org/licenses/by/2.0/",
    photos: [photo("rx7", "Mazda RX-7.jpg")]
  },
  {
    id: "demo-rally", car: "1975 Porsche 911 S", location: "Rallye des Princesses, France", handle: "archive",
    tapeTime: "JUN 01 2014 · 13:42", author: "Blood Destructor",
    license: "CC BY-SA 3.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/",
    photos: [photo("rally", "Porsche 911 S (1975) - Rallye des Princesses 2014.jpg")]
  }
].map(spot => ({ ...spot, sample: true, likes: 0, images: spot.photos.map(image => image.file) }));
