/**
 * TGCIS ERP — Indian States, Districts, PIN Code & Bank IFSC Auto-Lookup Helper
 */

export const INDIA_STATES_DISTRICTS = {
  'West Bengal': [
    'Alipurduar','Bankura','Birbhum','Cooch Behar','Dakshin Dinajpur','Darjeeling',
    'Hooghly','Howrah','Jalpaiguri','Jhargram','Kalimpong','Kolkata','Malda',
    'Murshidabad','Nadia','North 24 Parganas','Paschim Bardhaman','Paschim Medinipur',
    'Purba Bardhaman','Purba Medinipur','Purulia','South 24 Parganas','Uttar Dinajpur'
  ],
  'Kerala': [
    'Alappuzha','Ernakulam','Idukki','Kannur','Kasaragod','Kollam','Kottayam',
    'Kozhikode','Malappuram','Palakkad','Pathanamthitta','Thiruvananthapuram','Thrissur','Wayanad'
  ],
  'Bihar': [
    'Araria','Arwal','Aurangabad','Banka','Begusarai','Bhagalpur','Bhojpur','Buxar',
    'Darbhanga','East Champaran','Gaya','Gopalganj','Jamui','Jehanabad','Kaimur',
    'Katihar','Khagaria','Kishanganj','Lakhisarai','Madhepura','Madhubani','Munger',
    'Muzaffarpur','Nalanda','Nawada','Patna','Purnia','Rohtas','Saharsa','Samastipur',
    'Saran','Sheikhpura','Sheohar','Sitamarhi','Siwan','Supaul','Vaishali','West Champaran'
  ],
  'Assam': [
    'Barpeta','Bongaigaon','Cachar','Darrang','Dhemaji','Dhubri','Dibrugarh','Goalpara',
    'Golaghat','Hailakandi','Jorhat','Kamrup','Kamrup Metropolitan','Karimganj','Kokrajhar',
    'Lakhimpur','Morigaon','Nagaon','Nalbari','Sivasagar','Sonitpur','South Salmara-Mankachar','Tinsukia'
  ],
  'Jharkhand': [
    'Bokaro','Chatra','Deoghar','Dhanbad','Dumka','East Singhbhum','Garhwa','Giridih',
    'Godda','Gumla','Hazaribagh','Jamtara','Khunti','Koderma','Latehar','Lohardaga',
    'Pakur','Palamu','Ramgarh','Ranchi','Sahibganj','Seraikela Kharsawan','Simdega','West Singhbhum'
  ],
  'Uttar Pradesh': [
    'Agra','Aligarh','Azamgarh','Bareilly','Bijnor','Deoria','Ghaziabad','Gorakhpur',
    'Jaunpur','Kanpur Nagar','Lucknow','Meerut','Moradabad','Muzaffarnagar','Prayagraj',
    'Rampur','Saharanpur','Siddharthnagar','Sultanpur','Varanasi'
  ],
  'Karnataka': [
    'Bagalkot','Ballari','Belagavi','Bengaluru Rural','Bengaluru Urban','Bidar',
    'Dakshina Kannada','Davanagere','Dharwad','Hassan','Kalaburagi','Kodagu',
    'Mysuru','Raichur','Shivamogga','Tumakuru','Udupi','Uttara Kannada'
  ],
  'Tamil Nadu': [
    'Chennai','Coimbatore','Cuddalore','Erode','Kanchipuram','Kanniyakumari','Madurai',
    'Nagapattinam','Ramanathapuram','Salem','Thanjavur','Tiruchirappalli','Tirunelveli','Vellore'
  ],
  'Maharashtra': [
    'Aurangabad','Latur','Mumbai City','Mumbai Suburban','Nagpur','Nanded','Nashik',
    'Pune','Raigad','Ratnagiri','Satara','Solapur','Thane'
  ],
  'Odisha': [
    'Balasore','Bhadrak','Cuttack','Ganjam','Jajpur','Kendrapara','Khordha','Mayurbhanj','Puri','Sambalpur','Sundargarh'
  ],
  'Tripura': ['Dhalai','Gomati','Khowai','North Tripura','Sepahijala','South Tripura','Unakoti','West Tripura'],
  'Andhra Pradesh': ['Anantapur','Chittoor','East Godavari','Guntur','Krishna','Kurnool','Nellore','Visakhapatnam'],
  'Telangana': ['Adilabad','Hyderabad','Karimnagar','Khammam','Nalgonda','Nizamabad','Rangareddy','Warangal'],
  'Gujarat': ['Ahmedabad','Bharuch','Bhavnagar','Jamnagar','Rajkot','Surat','Vadodara'],
  'Rajasthan': ['Ajmer','Alwar','Bharatpur','Jaipur','Jodhpur','Kota','Udaipur'],
  'Madhya Pradesh': ['Bhopal','Gwalior','Indore','Jabalpur','Ujjain'],
  'Delhi': ['Central Delhi','East Delhi','New Delhi','North Delhi','South Delhi','West Delhi'],
  'Punjab': ['Amritsar','Jalandhar','Ludhiana','Patiala'],
  'Haryana': ['Faridabad','Gurugram','Mewat (Nuh)','Panipat'],
  'Uttarakhand': ['Dehradun','Haridwar','Nainital','Udham Singh Nagar'],
  'Meghalaya': ['East Khasi Hills','West Garo Hills'],
  'Manipur': ['Imphal East','Imphal West','Thoubal'],
  'Mizoram': ['Aizawl','Lunglei'],
  'Nagaland': ['Dimapur','Kohima'],
  'Arunachal Pradesh': ['Itanagar','Papum Pare'],
  'Sikkim': ['Gangtok','Namchi'],
  'Goa': ['North Goa','South Goa'],
  'Chhattisgarh': ['Bilaspur','Durg','Raipur'],
  'Himachal Pradesh': ['Kangra','Shimla'],
  'Jammu and Kashmir': ['Anantnag','Jammu','Srinagar'],
  'Ladakh': ['Kargil','Leh'],
  'Puducherry': ['Karaikal','Mahe','Puducherry'],
  'Lakshadweep': ['Lakshadweep'],
  'Andaman and Nicobar Islands': ['Nicobar','North and Middle Andaman','South Andaman'],
  'Chandigarh': ['Chandigarh'],
  'Dadra and Nagar Haveli and Daman and Diu': ['Dadra and Nagar Haveli','Daman','Diu']
};

export const INDIA_STATES = Object.keys(INDIA_STATES_DISTRICTS).sort();

export const BLOOD_GROUPS = ['A+','A-','B+','B-','O+','O-','AB+','AB-'];

export function buildStateOptionsHtml(selected = '') {
  const sel = String(selected || '').trim().toLowerCase();
  return `<option value="">-- Select State --</option>` +
    INDIA_STATES.map((st) => `<option value="${st}" ${st.toLowerCase() === sel ? 'selected' : ''}>${st}</option>`).join('');
}

export function buildDistrictOptionsHtml(stateName = '', selected = '') {
  const st = INDIA_STATES.find((k) => k.toLowerCase() === String(stateName || '').trim().toLowerCase());
  const list = st ? [...INDIA_STATES_DISTRICTS[st]] : [];
  const selRaw = String(selected || '').trim();
  if (selRaw && !list.some((d) => d.toLowerCase() === selRaw.toLowerCase())) list.unshift(selRaw);
  return `<option value="">${st ? '-- Select District --' : '-- Select State First --'}</option>` +
    list.map((d) => `<option value="${d}" ${d.toLowerCase() === selRaw.toLowerCase() ? 'selected' : ''}>${d}</option>`).join('');
}

export async function fetchPinDetails(pinCode) {
  const pin = String(pinCode || '').replace(/\D/g, '');
  if (pin.length !== 6) return null;
  try {
    const res = await fetch(`https://api.postalpincode.in/pincode/${pin}`);
    if (!res.ok) return null;
    const json = await res.json();
    const entry = Array.isArray(json) ? json[0] : null;
    if (entry?.Status === 'Success' && Array.isArray(entry.PostOffice) && entry.PostOffice.length) {
      const po = entry.PostOffice[0];
      return {
        pin,
        state: po.State || '',
        district: po.District || '',
        postOffice: po.Name || '',
        block: po.Block || ''
      };
    }
  } catch (_) {}
  return null;
}

export async function fetchIfscDetails(ifscCode) {
  const code = String(ifscCode || '').trim().toUpperCase();
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(code)) return null;
  try {
    const res = await fetch(`https://ifsc.razorpay.com/${code}`);
    if (!res.ok) return null;
    const d = await res.json();
    if (d && d.BANK) {
      return { ifsc: code, bankName: d.BANK || '', branch: d.BRANCH || '', city: d.CITY || '' };
    }
  } catch (_) {}
  return null;
}
